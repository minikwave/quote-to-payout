// Written by scripts/export-abi.mjs. Do not edit.
export const QUOTE_TO_PAYOUT = [
 {
  "inputs": [
   {
    "internalType": "contract IERC7984",
    "name": "token_",
    "type": "address"
   }
  ],
  "stateMutability": "nonpayable",
  "type": "constructor"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "AlreadyStarted",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "BadAddress",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "BadCount",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "BadDueDate",
  "type": "error"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "Cancelled",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "InvalidKMSSignatures",
  "type": "error"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "answerId",
    "type": "uint256"
   }
  ],
  "name": "NoOpenRequest",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "NotAllowedToPay",
  "type": "error"
 },
 {
  "inputs": [
   {
    "internalType": "uint48",
    "name": "dueAt",
    "type": "uint48"
   }
  ],
  "name": "NotDueYet",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "NotParty",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "NotPayee",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "NotPayer",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "ReentrancyGuardReentrantCall",
  "type": "error"
 },
 {
  "inputs": [
   {
    "internalType": "bytes32",
    "name": "handle",
    "type": "bytes32"
   },
   {
    "internalType": "address",
    "name": "sender",
    "type": "address"
   }
  ],
  "name": "SenderNotAllowedToUseHandle",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "TooManyViewers",
  "type": "error"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "UnknownOrder",
  "type": "error"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   }
  ],
  "name": "UnknownRun",
  "type": "error"
 },
 {
  "inputs": [],
  "name": "ZamaProtocolUnsupported",
  "type": "error"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "address",
    "name": "payer",
    "type": "address"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "agent",
    "type": "address"
   },
   {
    "indexed": false,
    "internalType": "uint48",
    "name": "until",
    "type": "uint48"
   }
  ],
  "name": "AgentSet",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "answerId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   },
   {
    "indexed": false,
    "internalType": "bool",
    "name": "paidInFull",
    "type": "bool"
   },
   {
    "indexed": false,
    "internalType": "uint48",
    "name": "askedAt",
    "type": "uint48"
   },
   {
    "indexed": false,
    "internalType": "uint32",
    "name": "orders",
    "type": "uint32"
   }
  ],
  "name": "AnswerPublished",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "answerId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "by",
    "type": "address"
   }
  ],
  "name": "AnswerRequested",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "proofId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "payee",
    "type": "address"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "verifier",
    "type": "address"
   },
   {
    "indexed": false,
    "internalType": "uint64",
    "name": "threshold",
    "type": "uint64"
   },
   {
    "indexed": false,
    "internalType": "uint256[]",
    "name": "orderIds",
    "type": "uint256[]"
   }
  ],
  "name": "AtLeastProved",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "payee",
    "type": "address"
   }
  ],
  "name": "OrderAccepted",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "OrderCancelled",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "payee",
    "type": "address"
   }
  ],
  "name": "OrderOpened",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "by",
    "type": "address"
   },
   {
    "indexed": false,
    "internalType": "uint32",
    "name": "payments",
    "type": "uint32"
   }
  ],
  "name": "PaymentRecorded",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": false,
    "internalType": "bytes32[]",
    "name": "handlesList",
    "type": "bytes32[]"
   },
   {
    "indexed": false,
    "internalType": "bytes",
    "name": "abiEncodedCleartexts",
    "type": "bytes"
   }
  ],
  "name": "PublicDecryptionVerified",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "payer",
    "type": "address"
   },
   {
    "indexed": false,
    "internalType": "uint256",
    "name": "firstOrder",
    "type": "uint256"
   },
   {
    "indexed": false,
    "internalType": "uint256",
    "name": "orders",
    "type": "uint256"
   },
   {
    "indexed": false,
    "internalType": "uint48",
    "name": "dueAt",
    "type": "uint48"
   },
   {
    "indexed": false,
    "internalType": "bytes32",
    "name": "referenceHash",
    "type": "bytes32"
   }
  ],
  "name": "RunOpened",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "auditor",
    "type": "address"
   },
   {
    "indexed": false,
    "internalType": "uint32",
    "name": "orders",
    "type": "uint32"
   }
  ],
  "name": "RunTotalShared",
  "type": "event"
 },
 {
  "anonymous": false,
  "inputs": [
   {
    "indexed": true,
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "viewer",
    "type": "address"
   },
   {
    "indexed": true,
    "internalType": "address",
    "name": "by",
    "type": "address"
   }
  ],
  "name": "ViewerAdded",
  "type": "event"
 },
 {
  "inputs": [],
  "name": "MAX_ORDERS",
  "outputs": [
   {
    "internalType": "uint256",
    "name": "",
    "type": "uint256"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [],
  "name": "MAX_PAID_AT_ONCE",
  "outputs": [
   {
    "internalType": "uint256",
    "name": "",
    "type": "uint256"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [],
  "name": "MAX_VIEWERS",
  "outputs": [
   {
    "internalType": "uint256",
    "name": "",
    "type": "uint256"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "accept",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   },
   {
    "internalType": "address",
    "name": "viewer",
    "type": "address"
   }
  ],
  "name": "addViewer",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [],
  "name": "answerCount",
  "outputs": [
   {
    "internalType": "uint32",
    "name": "",
    "type": "uint32"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "cancel",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [],
  "name": "confidentialProtocolId",
  "outputs": [
   {
    "internalType": "uint256",
    "name": "",
    "type": "uint256"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "address",
    "name": "payer",
    "type": "address"
   },
   {
    "internalType": "address",
    "name": "agent",
    "type": "address"
   }
  ],
  "name": "getAgent",
  "outputs": [
   {
    "internalType": "uint48",
    "name": "until",
    "type": "uint48"
   },
   {
    "internalType": "euint64",
    "name": "budget",
    "type": "bytes32"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "answerId",
    "type": "uint256"
   }
  ],
  "name": "getAnswer",
  "outputs": [
   {
    "components": [
     {
      "internalType": "uint32",
      "name": "runId",
      "type": "uint32"
     },
     {
      "internalType": "uint48",
      "name": "askedAt",
      "type": "uint48"
     },
     {
      "internalType": "uint32",
      "name": "orders",
      "type": "uint32"
     },
     {
      "internalType": "bool",
      "name": "published",
      "type": "bool"
     },
     {
      "internalType": "bool",
      "name": "paidInFull",
      "type": "bool"
     },
     {
      "internalType": "ebool",
      "name": "value",
      "type": "bytes32"
     }
    ],
    "internalType": "struct QuoteToPayout.Answer",
    "name": "",
    "type": "tuple"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "getOrder",
  "outputs": [
   {
    "components": [
     {
      "internalType": "uint32",
      "name": "runId",
      "type": "uint32"
     },
     {
      "internalType": "address",
      "name": "payee",
      "type": "address"
     },
     {
      "internalType": "bool",
      "name": "accepted",
      "type": "bool"
     },
     {
      "internalType": "bool",
      "name": "cancelled",
      "type": "bool"
     },
     {
      "internalType": "uint32",
      "name": "payments",
      "type": "uint32"
     },
     {
      "internalType": "euint64",
      "name": "quoted",
      "type": "bytes32"
     },
     {
      "internalType": "euint64",
      "name": "paid",
      "type": "bytes32"
     },
     {
      "internalType": "euint64",
      "name": "short",
      "type": "bytes32"
     },
     {
      "internalType": "ebool",
      "name": "complete",
      "type": "bytes32"
     }
    ],
    "internalType": "struct QuoteToPayout.Order",
    "name": "",
    "type": "tuple"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "proofId",
    "type": "uint256"
   }
  ],
  "name": "getProof",
  "outputs": [
   {
    "components": [
     {
      "internalType": "address",
      "name": "payee",
      "type": "address"
     },
     {
      "internalType": "uint48",
      "name": "provedAt",
      "type": "uint48"
     },
     {
      "internalType": "address",
      "name": "verifier",
      "type": "address"
     },
     {
      "internalType": "uint64",
      "name": "threshold",
      "type": "uint64"
     },
     {
      "internalType": "ebool",
      "name": "value",
      "type": "bytes32"
     },
     {
      "internalType": "uint32[]",
      "name": "orderIds",
      "type": "uint32[]"
     }
    ],
    "internalType": "struct QuoteToPayout.Proof",
    "name": "",
    "type": "tuple"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   }
  ],
  "name": "getRun",
  "outputs": [
   {
    "components": [
     {
      "internalType": "address",
      "name": "payer",
      "type": "address"
     },
     {
      "internalType": "uint48",
      "name": "dueAt",
      "type": "uint48"
     },
     {
      "internalType": "uint48",
      "name": "openedAt",
      "type": "uint48"
     },
     {
      "internalType": "uint32",
      "name": "firstOrder",
      "type": "uint32"
     },
     {
      "internalType": "uint32",
      "name": "orders",
      "type": "uint32"
     },
     {
      "internalType": "bool",
      "name": "settled",
      "type": "bool"
     },
     {
      "internalType": "bytes32",
      "name": "referenceHash",
      "type": "bytes32"
     }
    ],
    "internalType": "struct QuoteToPayout.Run",
    "name": "",
    "type": "tuple"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   },
   {
    "internalType": "address",
    "name": "auditor",
    "type": "address"
   }
  ],
  "name": "getTotal",
  "outputs": [
   {
    "components": [
     {
      "internalType": "uint48",
      "name": "sharedAt",
      "type": "uint48"
     },
     {
      "internalType": "uint32",
      "name": "orders",
      "type": "uint32"
     },
     {
      "internalType": "euint64",
      "name": "quoted",
      "type": "bytes32"
     },
     {
      "internalType": "euint64",
      "name": "paid",
      "type": "bytes32"
     }
    ],
    "internalType": "struct QuoteToPayout.Total",
    "name": "",
    "type": "tuple"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "getViewers",
  "outputs": [
   {
    "internalType": "address[]",
    "name": "",
    "type": "address[]"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   }
  ],
  "name": "latestAnswer",
  "outputs": [
   {
    "internalType": "uint32",
    "name": "answerId",
    "type": "uint32"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "address[]",
    "name": "payees",
    "type": "address[]"
   },
   {
    "internalType": "externalEuint64[]",
    "name": "quotes",
    "type": "bytes32[]"
   },
   {
    "internalType": "bytes",
    "name": "inputProof",
    "type": "bytes"
   },
   {
    "internalType": "uint48",
    "name": "dueAt",
    "type": "uint48"
   },
   {
    "internalType": "bytes32",
    "name": "referenceHash",
    "type": "bytes32"
   }
  ],
  "name": "openRun",
  "outputs": [
   {
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   }
  ],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [],
  "name": "orderCount",
  "outputs": [
   {
    "internalType": "uint32",
    "name": "",
    "type": "uint32"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   },
   {
    "internalType": "externalEuint64",
    "name": "amount",
    "type": "bytes32"
   },
   {
    "internalType": "bytes",
    "name": "inputProof",
    "type": "bytes"
   }
  ],
  "name": "pay",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "orderId",
    "type": "uint256"
   }
  ],
  "name": "payShortfall",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256[]",
    "name": "orderIds",
    "type": "uint256[]"
   }
  ],
  "name": "payShortfalls",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [],
  "name": "proofCount",
  "outputs": [
   {
    "internalType": "uint32",
    "name": "",
    "type": "uint32"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256[]",
    "name": "orderIds",
    "type": "uint256[]"
   },
   {
    "internalType": "uint64",
    "name": "threshold",
    "type": "uint64"
   },
   {
    "internalType": "address",
    "name": "verifier",
    "type": "address"
   }
  ],
  "name": "proveAtLeast",
  "outputs": [
   {
    "internalType": "uint256",
    "name": "proofId",
    "type": "uint256"
   }
  ],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "answerId",
    "type": "uint256"
   },
   {
    "internalType": "bool",
    "name": "paidInFull",
    "type": "bool"
   },
   {
    "internalType": "bytes",
    "name": "decryptionProof",
    "type": "bytes"
   }
  ],
  "name": "publishAnswer",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "address",
    "name": "agent",
    "type": "address"
   }
  ],
  "name": "removeAgent",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   }
  ],
  "name": "requestAnswer",
  "outputs": [
   {
    "internalType": "uint256",
    "name": "answerId",
    "type": "uint256"
   }
  ],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [],
  "name": "runCount",
  "outputs": [
   {
    "internalType": "uint32",
    "name": "",
    "type": "uint32"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "address",
    "name": "agent",
    "type": "address"
   },
   {
    "internalType": "externalEuint64",
    "name": "budget",
    "type": "bytes32"
   },
   {
    "internalType": "bytes",
    "name": "inputProof",
    "type": "bytes"
   },
   {
    "internalType": "uint48",
    "name": "until",
    "type": "uint48"
   }
  ],
  "name": "setAgent",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [
   {
    "internalType": "uint256",
    "name": "runId",
    "type": "uint256"
   },
   {
    "internalType": "address",
    "name": "auditor",
    "type": "address"
   }
  ],
  "name": "shareRunTotal",
  "outputs": [],
  "stateMutability": "nonpayable",
  "type": "function"
 },
 {
  "inputs": [],
  "name": "token",
  "outputs": [
   {
    "internalType": "contract IERC7984",
    "name": "",
    "type": "address"
   }
  ],
  "stateMutability": "view",
  "type": "function"
 }
] as const;
