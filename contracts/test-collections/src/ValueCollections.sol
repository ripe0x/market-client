// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// A collection whose tokens carry redeemable ETH, used only by the client's local chains and
// tests. Kept apart from TestCollections.sol so that file's compiled artifacts stay unchanged.

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";

/// ERC721 whose tokens carry redeemable ETH: draft ERC-8060 (`IERC721Value`), as Shapes and TBD
/// implement it. `setValue` moves a token's value without moving ETH, standing in for a value
/// that falls over time, so only use it to lower one.
contract ValueNFT is ERC721 {
    mapping(uint256 => uint256) private value;
    uint256 public totalSupply;

    constructor() ERC721("Backed", "BCK") {}

    function mint(address to) external payable returns (uint256 id) {
        id = ++totalSupply;
        value[id] = msg.value;
        _mint(to, id);
    }

    function valueOf(uint256 id) external view returns (uint256) {
        _requireOwned(id);
        return value[id];
    }

    function setValue(uint256 id, uint256 v) external {
        require(v <= value[id], "lower only");
        value[id] = v;
    }

    function burn(uint256 id) external {
        require(ownerOf(id) == msg.sender, "owner");
        uint256 v = value[id];
        delete value[id];
        _burn(id);
        if (v != 0) {
            (bool ok,) = msg.sender.call{value: v}("");
            require(ok, "pay");
        }
    }

    function supportsInterface(bytes4 id) public view override returns (bool) {
        return id == 0x88495fe7 || super.supportsInterface(id);
    }
}
