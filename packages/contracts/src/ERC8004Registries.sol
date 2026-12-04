// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {ERC721, ERC721URIStorage} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";

/// @title ERC8004Registries
/// @notice ERC-8004 (Trustless Agents, Draft) identity, reputation and validation registries in one contract.
/// @dev agentId is the ERC-721 tokenId and agentURI its tokenURI. ghost-desk files each MPS risk pass as a
/// validation request whose `requestHash` is the `mpsCommitmentHash`, answered by the qpuSigner as validator.
/// The subset implemented and why is in docs/decisions/005-contracts-sponsor-apis.md.
contract ERC8004Registries is ERC721URIStorage {
    struct Feedback {
        int128 value;
        uint8 valueDecimals;
        bool isRevoked;
        string tag1;
        string tag2;
    }

    struct ValidationStatus {
        address validatorAddress;
        uint256 agentId;
        uint8 response;
        bytes32 responseHash;
        string tag;
        uint256 lastUpdate;
    }

    uint8 public constant MAX_VALUE_DECIMALS = 18;
    uint8 public constant MAX_RESPONSE = 100;

    /// @notice Agents are numbered 1..agentCount; retired ones keep their id and drop out of `getAllAgents`.
    uint256 public agentCount;

    /// @dev Per client, feedback index i (1-based, as in getLastIndex) lives at [i - 1].
    mapping(uint256 agentId => mapping(address client => Feedback[])) internal _feedback;
    mapping(bytes32 requestHash => ValidationStatus) internal _validations;
    mapping(uint256 agentId => bytes32[]) internal _agentValidations;

    event Registered(uint256 indexed agentId, string agentURI, address indexed owner);
    event URIUpdated(uint256 indexed agentId, string newURI, address indexed updatedBy);
    event Retired(uint256 indexed agentId);
    event NewFeedback(
        uint256 indexed agentId,
        address indexed clientAddress,
        uint64 feedbackIndex,
        int128 value,
        uint8 valueDecimals,
        string indexed indexedTag1,
        string tag1,
        string tag2,
        string endpoint,
        string feedbackURI,
        bytes32 feedbackHash
    );
    event FeedbackRevoked(uint256 indexed agentId, address indexed clientAddress, uint64 indexed feedbackIndex);
    event ValidationRequest(
        address indexed validatorAddress, uint256 indexed agentId, string requestURI, bytes32 indexed requestHash
    );
    event ValidationResponse(
        address indexed validatorAddress,
        uint256 indexed agentId,
        bytes32 indexed requestHash,
        uint8 response,
        string responseURI,
        bytes32 responseHash,
        string tag
    );

    error SelfFeedback(uint256 agentId);
    error InvalidValueDecimals(uint8 valueDecimals);
    error UnknownFeedback(uint256 agentId, address clientAddress, uint64 feedbackIndex);
    error ValidationRequestExists(bytes32 requestHash);
    error UnknownValidationRequest(bytes32 requestHash);
    error NotValidator(bytes32 requestHash, address caller);
    error InvalidResponse(uint8 response);

    constructor() ERC721("ghost-desk ERC-8004 Agent", "GDAGENT") {}

    // ── Identity ──

    /// @notice Mints a new agent identity to the caller.
    /// @param agentURI Registration file URI (ERC-8004 agent card).
    /// @return agentId The new ERC-721 token id.
    function register(string calldata agentURI) external returns (uint256 agentId) {
        agentId = ++agentCount;
        _mint(msg.sender, agentId);
        _setTokenURI(agentId, agentURI);
        emit Registered(agentId, agentURI, msg.sender);
    }

    /// @notice Points the agent at a new registration file. Owner or approved operator only.
    function setAgentURI(uint256 agentId, string calldata newURI) external {
        _checkAuthorized(_ownerOf(agentId), msg.sender, agentId);
        _setTokenURI(agentId, newURI);
        emit URIUpdated(agentId, newURI, msg.sender);
    }

    /// @notice Burns a guillotined agent's identity so peers stop discovering it. Its history stays readable.
    function retire(uint256 agentId) external {
        _checkAuthorized(_ownerOf(agentId), msg.sender, agentId);
        _burn(agentId);
        emit Retired(agentId);
    }

    /// @notice Every live (not retired) agent id, ascending: on-chain peer discovery (AGENTS.md §3.5).
    function getAllAgents() external view returns (uint256[] memory agentIds) {
        uint256 count = agentCount;
        agentIds = new uint256[](count);
        uint256 live;
        for (uint256 id = 1; id <= count; ++id) {
            if (_ownerOf(id) != address(0)) agentIds[live++] = id;
        }
        assembly ("memory-safe") {
            mstore(agentIds, live)
        }
    }

    // ── Reputation ──

    /// @notice Records a client's fixed-point score (`value / 10^valueDecimals`) for a live agent.
    /// @dev ERC-8004 forbids feedback from the agent's own owner or operators. Only `tag1`/`tag2` are stored;
    /// `endpoint`, `feedbackURI` and `feedbackHash` are emitted for indexers.
    function giveFeedback(
        uint256 agentId,
        int128 value,
        uint8 valueDecimals,
        string calldata tag1,
        string calldata tag2,
        string calldata endpoint,
        string calldata feedbackURI,
        bytes32 feedbackHash
    ) external {
        address owner = _requireOwned(agentId);
        if (_isAuthorized(owner, msg.sender, agentId)) revert SelfFeedback(agentId);
        if (valueDecimals > MAX_VALUE_DECIMALS) revert InvalidValueDecimals(valueDecimals);
        Feedback[] storage list = _feedback[agentId][msg.sender];
        list.push(Feedback(value, valueDecimals, false, tag1, tag2));
        emit NewFeedback(
            agentId,
            msg.sender,
            uint64(list.length),
            value,
            valueDecimals,
            tag1,
            tag1,
            tag2,
            endpoint,
            feedbackURI,
            feedbackHash
        );
    }

    /// @notice Revokes the caller's own feedback; it stays readable with `isRevoked` set.
    function revokeFeedback(uint256 agentId, uint64 feedbackIndex) external {
        _feedbackAt(agentId, msg.sender, feedbackIndex).isRevoked = true;
        emit FeedbackRevoked(agentId, msg.sender, feedbackIndex);
    }

    /// @notice One feedback entry by its 1-based per-client index.
    function readFeedback(uint256 agentId, address clientAddress, uint64 feedbackIndex)
        external
        view
        returns (int128 value, uint8 valueDecimals, string memory tag1, string memory tag2, bool isRevoked)
    {
        Feedback storage f = _feedbackAt(agentId, clientAddress, feedbackIndex);
        return (f.value, f.valueDecimals, f.tag1, f.tag2, f.isRevoked);
    }

    /// @notice How many feedback entries `clientAddress` has left for the agent (the last 1-based index).
    function getLastIndex(uint256 agentId, address clientAddress) external view returns (uint64) {
        return uint64(_feedback[agentId][clientAddress].length);
    }

    // ── Validation ──

    /// @notice Asks `validatorAddress` to attest to `requestHash` (for ghost-desk: an MPS commitment hash).
    /// Owner or approved operator only; each hash is requested once.
    function validationRequest(
        address validatorAddress,
        uint256 agentId,
        string calldata requestURI,
        bytes32 requestHash
    ) external {
        _checkAuthorized(_ownerOf(agentId), msg.sender, agentId);
        if (_validations[requestHash].validatorAddress != address(0)) revert ValidationRequestExists(requestHash);
        ValidationStatus storage s = _validations[requestHash];
        s.validatorAddress = validatorAddress;
        s.agentId = agentId;
        _agentValidations[agentId].push(requestHash);
        emit ValidationRequest(validatorAddress, agentId, requestURI, requestHash);
    }

    /// @notice The requested validator answers 0..100; it may answer again, the latest answer wins.
    function validationResponse(
        bytes32 requestHash,
        uint8 response,
        string calldata responseURI,
        bytes32 responseHash,
        string calldata tag
    ) external {
        ValidationStatus storage s = _validations[requestHash];
        if (s.validatorAddress == address(0)) revert UnknownValidationRequest(requestHash);
        if (msg.sender != s.validatorAddress) revert NotValidator(requestHash, msg.sender);
        if (response > MAX_RESPONSE) revert InvalidResponse(response);
        s.response = response;
        s.responseHash = responseHash;
        s.tag = tag;
        s.lastUpdate = block.timestamp;
        emit ValidationResponse(s.validatorAddress, s.agentId, requestHash, response, responseURI, responseHash, tag);
    }

    /// @notice A request's latest state; `lastUpdate` is 0 until the validator answers.
    function getValidationStatus(bytes32 requestHash)
        external
        view
        returns (
            address validatorAddress,
            uint256 agentId,
            uint8 response,
            bytes32 responseHash,
            string memory tag,
            uint256 lastUpdate
        )
    {
        ValidationStatus storage s = _validations[requestHash];
        if (s.validatorAddress == address(0)) revert UnknownValidationRequest(requestHash);
        return (s.validatorAddress, s.agentId, s.response, s.responseHash, s.tag, s.lastUpdate);
    }

    /// @notice Every request hash filed for the agent, oldest first.
    function getAgentValidations(uint256 agentId) external view returns (bytes32[] memory) {
        return _agentValidations[agentId];
    }

    function _feedbackAt(uint256 agentId, address clientAddress, uint64 feedbackIndex)
        internal
        view
        returns (Feedback storage)
    {
        Feedback[] storage list = _feedback[agentId][clientAddress];
        if (feedbackIndex == 0 || feedbackIndex > list.length) {
            revert UnknownFeedback(agentId, clientAddress, feedbackIndex);
        }
        return list[feedbackIndex - 1];
    }
}
