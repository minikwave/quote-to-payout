// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {FHESafeMath} from "@openzeppelin/confidential-contracts/utils/FHESafeMath.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ZamaConfigByChain} from "./ZamaConfigByChain.sol";

/**
 * @title QuoteToPayout
 * @notice Records, in encrypted form, how much of an agreed amount actually arrived.
 *
 * A confidential (ERC-7984) transfer that exceeds the sender's balance does not revert. It succeeds and moves
 * zero, and nobody can see that from the chain. So a successful transaction is not proof of a payment. Every
 * payment made through this contract uses the amount the token says it moved, adds it to the order, and keeps
 * three encrypted answers up to date: how much arrived, how much is still short, and whether the order is paid
 * in full.
 *
 * - The payer and the payee can decrypt the answers of their own order. Nobody else can, unless one of them adds
 *   a viewer.
 * - The payer can let an agent run the payouts. The agent calls {payShortfall}, which pays the encrypted
 *   shortfall under an encrypted budget. It never learns a quote, a payment or its budget.
 * - One public yes or no can be published for a whole run: "every order was paid in full". No amount is.
 * - A payee can prove "I was paid at least X" to one verifier.
 *
 * Tokens move from the payer to the payee directly. This contract never holds them, has no owner, no fee and no
 * upgrade path, and works with one token fixed at deployment.
 */
contract QuoteToPayout is ZamaConfigByChain, ReentrancyGuard {
    /// Orders in one run. Bounds the depth of the encrypted sums and the gas of one call.
    uint256 public constant MAX_ORDERS = 20;
    /// Orders one {payShortfalls} call can pay. Each transfer builds on the balance the last one left, and the
    /// network limits how long such a chain of encrypted steps may get in one transaction.
    uint256 public constant MAX_PAID_AT_ONCE = 6;
    /// Extra addresses that may read one order.
    uint256 public constant MAX_VIEWERS = 3;

    struct Run {
        address payer;
        uint48 dueAt;
        uint48 openedAt;
        uint32 firstOrder;
        uint32 orders;
        /// A published answer said every order was paid in full. Once true it stays true: a payment cannot be undone here.
        bool settled;
        /// Hash of whatever the parties agreed on off chain: an invoice list, a contract, a payroll file.
        bytes32 referenceHash;
    }

    struct Order {
        uint32 runId;
        address payee;
        bool accepted;
        bool cancelled;
        uint32 payments;
        euint64 quoted;
        euint64 paid;
        euint64 short;
        ebool complete;
    }

    struct Agent {
        uint48 until;
        euint64 budget;
    }

    /// One request for the public answer. Requests are kept apart, so nobody can replace or outdate another's.
    struct Answer {
        uint32 runId;
        uint48 askedAt;
        uint32 orders;
        bool published;
        bool paidInFull;
        ebool value;
    }

    /// "The listed orders paid this payee at least `threshold`", readable by the payee and one verifier. The orders are
    /// kept, because the answer means little without knowing who paid: anybody can pay themselves from another account.
    struct Proof {
        address payee;
        uint48 provedAt;
        address verifier;
        uint64 threshold;
        ebool value;
        uint32[] orderIds;
    }

    /// The totals of a run as an auditor was shown them. A later share replaces the earlier one.
    struct Total {
        uint48 sharedAt;
        uint32 orders;
        euint64 quoted;
        euint64 paid;
    }

    IERC7984 public immutable token;

    uint32 public runCount;
    uint32 public orderCount;
    uint32 public answerCount;
    uint32 public proofCount;

    mapping(uint256 runId => Run) private _runs;
    mapping(uint256 orderId => Order) private _orders;
    mapping(uint256 orderId => address[]) private _viewers;
    mapping(address payer => mapping(address agent => Agent)) private _agents;
    mapping(uint256 answerId => Answer) private _answers;
    mapping(uint256 proofId => Proof) private _proofs;
    mapping(uint256 runId => mapping(address auditor => Total)) private _totals;
    /// The newest request of a run. An older one can still be published, and `settled` does not depend on it.
    mapping(uint256 runId => uint32 answerId) public latestAnswer;

    event RunOpened(uint256 indexed runId, address indexed payer, uint256 firstOrder, uint256 orders, uint48 dueAt, bytes32 referenceHash);
    event OrderOpened(uint256 indexed orderId, uint256 indexed runId, address indexed payee);
    event OrderAccepted(uint256 indexed orderId, address indexed payee);
    event OrderCancelled(uint256 indexed orderId);
    /// The amount is not in the event, and neither is whether it was zero.
    event PaymentRecorded(uint256 indexed orderId, address indexed by, uint32 payments);
    event ViewerAdded(uint256 indexed orderId, address indexed viewer, address indexed by);
    event AgentSet(address indexed payer, address indexed agent, uint48 until);
    event AnswerRequested(uint256 indexed answerId, uint256 indexed runId, address indexed by);
    /// "At `askedAt`, every one of the `orders` orders of this run that were not cancelled was paid in full", or not.
    event AnswerPublished(uint256 indexed answerId, uint256 indexed runId, bool paidInFull, uint48 askedAt, uint32 orders);
    event AtLeastProved(uint256 indexed proofId, address indexed payee, address indexed verifier, uint64 threshold, uint256[] orderIds);
    event RunTotalShared(uint256 indexed runId, address indexed auditor, uint32 orders);

    error BadCount();
    error BadAddress();
    error BadDueDate();
    error UnknownRun(uint256 runId);
    error UnknownOrder(uint256 orderId);
    error NotPayer();
    error NotPayee();
    error NotParty();
    error NotAllowedToPay();
    error AlreadyStarted(uint256 orderId);
    error Cancelled(uint256 orderId);
    error TooManyViewers();
    error NotDueYet(uint48 dueAt);
    error NoOpenRequest(uint256 answerId);

    constructor(IERC7984 token_) {
        if (address(token_) == address(0)) revert BadAddress();
        token = token_;
    }

    // ---------------------------------------------------------------------------------------------------------
    // Agreeing on what has to arrive
    // ---------------------------------------------------------------------------------------------------------

    /**
     * @notice Open a run of up to {MAX_ORDERS} orders. `quotes[i]` is the encrypted amount that has to reach
     * `payees[i]`. All of them share one input proof, so a run costs one signature.
     */
    function openRun(
        address[] calldata payees,
        externalEuint64[] calldata quotes,
        bytes calldata inputProof,
        uint48 dueAt,
        bytes32 referenceHash
    ) external returns (uint256 runId) {
        uint256 n = payees.length;
        if (n == 0 || n > MAX_ORDERS || quotes.length != n) revert BadCount();
        if (dueAt <= block.timestamp) revert BadDueDate();

        runId = ++runCount;
        uint32 first = orderCount + 1;
        _runs[runId] = Run({
            payer: msg.sender,
            dueAt: dueAt,
            openedAt: uint48(block.timestamp),
            firstOrder: first,
            orders: uint32(n),
            settled: false,
            referenceHash: referenceHash
        });
        emit RunOpened(runId, msg.sender, first, n, dueAt, referenceHash);

        for (uint256 i = 0; i < n; ++i) {
            address payee = payees[i];
            if (payee == address(0) || payee == msg.sender) revert BadAddress();
            uint256 orderId = first + i;
            Order storage o = _orders[orderId];
            o.runId = uint32(runId);
            o.payee = payee;
            o.quoted = FHE.fromExternal(quotes[i], inputProof);
            o.paid = FHE.asEuint64(0);
            o.short = o.quoted;
            o.complete = FHE.eq(o.quoted, 0);
            _grant(o.quoted, msg.sender, payee);
            _refreshAccess(orderId, o, msg.sender);
            emit OrderOpened(orderId, runId, payee);
        }
        orderCount = first + uint32(n) - 1;
    }

    /// @notice The payee read the quote and agrees with it. Paying does not wait for this; the flag is public.
    function accept(uint256 orderId) external {
        Order storage o = _live(orderId);
        if (o.payee != msg.sender) revert NotPayee();
        if (!o.accepted) {
            o.accepted = true;
            emit OrderAccepted(orderId, msg.sender);
        }
    }

    /// @notice Drop an order nobody accepted and nobody paid into.
    function cancel(uint256 orderId) external {
        Order storage o = _live(orderId);
        if (_runs[o.runId].payer != msg.sender) revert NotPayer();
        if (o.accepted || o.payments != 0) revert AlreadyStarted(orderId);
        o.cancelled = true;
        emit OrderCancelled(orderId);
    }

    // ---------------------------------------------------------------------------------------------------------
    // Paying
    // ---------------------------------------------------------------------------------------------------------

    /**
     * @notice Pay an encrypted amount of the payer's choice into an order. The payer must have made this
     * contract an operator of the token. What counts is the amount the token moved, which is zero when the
     * balance was too low.
     */
    function pay(uint256 orderId, externalEuint64 amount, bytes calldata inputProof) external nonReentrant {
        Order storage o = _live(orderId);
        address payer = _runs[o.runId].payer;
        if (payer != msg.sender) revert NotPayer();
        _move(orderId, o, payer, FHE.fromExternal(amount, inputProof));
    }

    /**
     * @notice Pay exactly what an order is still short. Callable by the payer, or by an agent of the payer
     * inside its encrypted budget. The caller passes no amount and learns none: if the budget does not cover
     * the shortfall, or the balance does not, zero moves and the order stays short.
     */
    function payShortfall(uint256 orderId) external nonReentrant {
        _payShortfall(orderId);
    }

    /// @notice {payShortfall} for up to {MAX_PAID_AT_ONCE} orders in one transaction.
    function payShortfalls(uint256[] calldata orderIds) external nonReentrant {
        uint256 n = orderIds.length;
        if (n == 0 || n > MAX_PAID_AT_ONCE) revert BadCount();
        for (uint256 i = 0; i < n; ++i) _payShortfall(orderIds[i]);
    }

    function _payShortfall(uint256 orderId) private {
        Order storage o = _live(orderId);
        address payer = _runs[o.runId].payer;
        if (msg.sender == payer) {
            _move(orderId, o, payer, o.short);
            return;
        }
        // A payee sees what it receives. As the agent it could read the budget off its own payments.
        Agent storage a = _agents[payer][msg.sender];
        if (a.until < block.timestamp || msg.sender == o.payee) revert NotAllowedToPay();
        euint64 amount = FHE.select(FHE.le(o.short, a.budget), o.short, FHE.asEuint64(0));
        euint64 moved = _move(orderId, o, payer, amount);
        // moved <= amount <= budget, so this cannot wrap.
        a.budget = FHE.sub(a.budget, moved);
        FHE.allowThis(a.budget);
        FHE.allow(a.budget, payer);
    }

    /// @notice Let `agent` run {payShortfall} and {payShortfalls} on the caller's orders until `until`, up to an encrypted budget.
    function setAgent(address agent, externalEuint64 budget, bytes calldata inputProof, uint48 until) external {
        if (agent == address(0) || agent == msg.sender) revert BadAddress();
        if (until <= block.timestamp) revert BadDueDate();
        euint64 b = FHE.fromExternal(budget, inputProof);
        FHE.allowThis(b);
        FHE.allow(b, msg.sender);
        _agents[msg.sender][agent] = Agent({until: until, budget: b});
        emit AgentSet(msg.sender, agent, until);
    }

    function removeAgent(address agent) external {
        delete _agents[msg.sender][agent];
        emit AgentSet(msg.sender, agent, 0);
    }

    function _move(uint256 orderId, Order storage o, address payer, euint64 amount) private returns (euint64 moved) {
        FHE.allowTransient(amount, address(token));
        moved = token.confidentialTransferFrom(payer, o.payee, amount);
        o.paid = FHESafeMath.saturatingAdd(o.paid, moved);
        o.complete = FHE.ge(o.paid, o.quoted);
        o.short = FHE.select(o.complete, FHE.asEuint64(0), FHE.sub(o.quoted, o.paid));
        o.payments += 1;
        _refreshAccess(orderId, o, payer);
        emit PaymentRecorded(orderId, msg.sender, o.payments);
    }

    // ---------------------------------------------------------------------------------------------------------
    // Showing someone else, and only what they need
    // ---------------------------------------------------------------------------------------------------------

    /// @notice Let one more address read this order, now and after later payments. It cannot be taken back.
    function addViewer(uint256 orderId, address viewer) external {
        Order storage o = _live(orderId);
        address payer = _runs[o.runId].payer;
        if (msg.sender != payer && msg.sender != o.payee) revert NotParty();
        if (viewer == address(0)) revert BadAddress();
        address[] storage v = _viewers[orderId];
        if (v.length >= MAX_VIEWERS) revert TooManyViewers();
        v.push(viewer);
        FHE.allow(o.quoted, viewer);
        FHE.allow(o.paid, viewer);
        FHE.allow(o.short, viewer);
        FHE.allow(o.complete, viewer);
        emit ViewerAdded(orderId, viewer, msg.sender);
    }

    /**
     * @notice The payee proves to `verifier` that the listed orders together paid at least `threshold`. The
     * verifier can decrypt a single yes or no. The threshold and the orders are public, the amounts are not. Whether
     * the payers of those orders are who the payee says they are is for the verifier to judge.
     */
    function proveAtLeast(uint256[] calldata orderIds, uint64 threshold, address verifier) external returns (uint256 proofId) {
        uint256 n = orderIds.length;
        if (n == 0 || n > MAX_ORDERS) revert BadCount();
        if (verifier == address(0)) revert BadAddress();
        euint64[] memory paid = new euint64[](n);
        uint32[] memory ids = new uint32[](n);
        uint256 last = 0;
        for (uint256 i = 0; i < n; ++i) {
            // Ascending ids, so no order is counted twice.
            if (orderIds[i] <= last) revert BadCount();
            last = orderIds[i];
            Order storage o = _live(orderIds[i]);
            if (o.payee != msg.sender) revert NotPayee();
            paid[i] = o.paid;
            ids[i] = uint32(last);
        }
        ebool value = FHE.ge(_sum(paid, n), threshold);
        FHE.allowThis(value);
        FHE.allow(value, msg.sender);
        FHE.allow(value, verifier);
        proofId = ++proofCount;
        _proofs[proofId] = Proof({
            payee: msg.sender,
            provedAt: uint48(block.timestamp),
            verifier: verifier,
            threshold: threshold,
            value: value,
            orderIds: ids
        });
        emit AtLeastProved(proofId, msg.sender, verifier, threshold, orderIds);
    }

    /// @notice The payer shows an auditor the total quoted and the total paid of a run of two orders or more, and
    /// no single order.
    function shareRunTotal(uint256 runId, address auditor) external {
        Run storage r = _run(runId);
        if (r.payer != msg.sender) revert NotPayer();
        if (auditor == address(0)) revert BadAddress();
        euint64[] memory quotes = new euint64[](r.orders);
        euint64[] memory payments = new euint64[](r.orders);
        uint256 n;
        for (uint256 id = r.firstOrder; id < uint256(r.firstOrder) + r.orders; ++id) {
            Order storage o = _orders[id];
            if (o.cancelled) continue;
            quotes[n] = o.quoted;
            payments[n] = o.paid;
            ++n;
        }
        // One order has no total to hide it in.
        if (n < 2) revert BadCount();
        euint64 quoted = _sum(quotes, n);
        euint64 paid = _sum(payments, n);
        _grant(quoted, msg.sender, auditor);
        _grant(paid, msg.sender, auditor);
        _totals[runId][auditor] = Total({sharedAt: uint48(block.timestamp), orders: uint32(n), quoted: quoted, paid: paid});
        emit RunTotalShared(runId, auditor, uint32(n));
    }

    // ---------------------------------------------------------------------------------------------------------
    // One public answer for a whole run
    // ---------------------------------------------------------------------------------------------------------

    /**
     * @notice Ask for the public answer to "was every order of this run paid in full?". The payer can ask at any
     * time, a payee of the run only after the due date. This makes one encrypted yes or no publicly decryptable
     * and nothing else. A "no" does not say which order is short or by how much.
     */
    function requestAnswer(uint256 runId) external returns (uint256 answerId) {
        Run storage r = _run(runId);
        bool isPayee;
        uint32 counted;
        ebool value;
        for (uint256 id = r.firstOrder; id < uint256(r.firstOrder) + r.orders; ++id) {
            Order storage o = _orders[id];
            if (o.cancelled) continue;
            if (o.payee == msg.sender) isPayee = true;
            value = counted == 0 ? o.complete : FHE.and(value, o.complete);
            counted += 1;
        }
        if (counted == 0) revert BadCount();
        if (msg.sender != r.payer) {
            if (!isPayee) revert NotParty();
            if (block.timestamp < r.dueAt) revert NotDueYet(r.dueAt);
        }
        // With one order this would publish the handle the parties already hold. A fresh one keeps the published
        // answer apart from the private one.
        if (counted == 1) value = FHE.and(value, true);
        FHE.allowThis(value);
        FHE.makePubliclyDecryptable(value);
        answerId = ++answerCount;
        _answers[answerId] = Answer({
            runId: uint32(runId),
            askedAt: uint48(block.timestamp),
            orders: counted,
            published: false,
            paidInFull: false,
            value: value
        });
        latestAnswer[runId] = uint32(answerId);
        emit AnswerRequested(answerId, runId, msg.sender);
    }

    /**
     * @notice Put the decrypted answer on chain with the signatures of the key network. Anyone can send it. The
     * answer is about the moment it was asked: a "no" stays true for that moment even if the rest arrived since,
     * and the payer can ask again.
     */
    function publishAnswer(uint256 answerId, bool paidInFull, bytes calldata decryptionProof) external {
        Answer storage a = _answers[answerId];
        if (a.runId == 0 || a.published) revert NoOpenRequest(answerId);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = ebool.unwrap(a.value);
        FHE.checkSignatures(handles, abi.encode(paidInFull), decryptionProof);
        a.published = true;
        a.paidInFull = paidInFull;
        if (paidInFull) _runs[a.runId].settled = true;
        emit AnswerPublished(answerId, a.runId, paidInFull, a.askedAt, a.orders);
    }

    // ---------------------------------------------------------------------------------------------------------
    // Reading. Handles are public; only the addresses they were allowed to can decrypt them.
    // ---------------------------------------------------------------------------------------------------------

    function getRun(uint256 runId) external view returns (Run memory) {
        return _run(runId);
    }

    function getOrder(uint256 orderId) external view returns (Order memory) {
        Order storage o = _orders[orderId];
        if (o.payee == address(0)) revert UnknownOrder(orderId);
        return o;
    }

    function getViewers(uint256 orderId) external view returns (address[] memory) {
        return _viewers[orderId];
    }

    function getAgent(address payer, address agent) external view returns (uint48 until, euint64 budget) {
        Agent storage a = _agents[payer][agent];
        return (a.until, a.budget);
    }

    function getAnswer(uint256 answerId) external view returns (Answer memory) {
        return _answers[answerId];
    }

    function getProof(uint256 proofId) external view returns (Proof memory) {
        return _proofs[proofId];
    }

    function getTotal(uint256 runId, address auditor) external view returns (Total memory) {
        return _totals[runId][auditor];
    }

    // ---------------------------------------------------------------------------------------------------------

    function _run(uint256 runId) private view returns (Run storage r) {
        r = _runs[runId];
        if (r.payer == address(0)) revert UnknownRun(runId);
    }

    function _live(uint256 orderId) private view returns (Order storage o) {
        o = _orders[orderId];
        if (o.payee == address(0)) revert UnknownOrder(orderId);
        if (o.cancelled) revert Cancelled(orderId);
    }

    /// Adds in pairs, so twenty values take five steps in a row and not nineteen.
    function _sum(euint64[] memory v, uint256 n) private returns (euint64) {
        while (n > 1) {
            uint256 half = n / 2;
            for (uint256 i = 0; i < half; ++i) v[i] = FHESafeMath.saturatingAdd(v[2 * i], v[2 * i + 1]);
            if (n % 2 == 1) v[half] = v[n - 1];
            n = half + (n % 2);
        }
        return v[0];
    }

    function _grant(euint64 v, address a, address b) private {
        FHE.allowThis(v);
        FHE.allow(v, a);
        FHE.allow(v, b);
    }

    /// The paid, short and complete values are new ciphertexts after every payment, so access is given again.
    function _refreshAccess(uint256 orderId, Order storage o, address payer) private {
        _grant(o.paid, payer, o.payee);
        _grant(o.short, payer, o.payee);
        FHE.allowThis(o.complete);
        FHE.allow(o.complete, payer);
        FHE.allow(o.complete, o.payee);
        address[] storage v = _viewers[orderId];
        for (uint256 i = 0; i < v.length; ++i) {
            FHE.allow(o.paid, v[i]);
            FHE.allow(o.short, v[i]);
            FHE.allow(o.complete, v[i]);
        }
    }
}
