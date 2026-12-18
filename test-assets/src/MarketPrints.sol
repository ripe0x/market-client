// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @notice Open edition for testing NFT sales on Sepolia.
/// @dev Anyone can mint one print per call. The deployer receives a 5% royalty where honored.
contract MarketPrints is ERC721, ERC2981 {
    uint256 public totalSupply;

    constructor() ERC721("Market Prints", "PRINT") {
        _setDefaultRoyalty(msg.sender, 500);
    }

    function mint() external returns (uint256 tokenId) {
        tokenId = ++totalSupply;
        _safeMint(msg.sender, tokenId);
    }

    function supportsInterface(bytes4 id) public view override(ERC721, ERC2981) returns (bool) {
        return super.supportsInterface(id);
    }

    function tokenURI(uint256 id) public view override returns (string memory) {
        _requireOwned(id);
        bytes memory json = bytes(string.concat(
            '{"name":"Market Print #',
            Strings.toString(id),
            '","description":"An open edition for testing NFT sales on Sepolia.","image":"data:image/svg+xml;base64,',
            Base64.encode(_print(id)),
            '"}'
        ));
        return string.concat("data:application/json;base64,", Base64.encode(json));
    }

    function _print(uint256 id) private pure returns (bytes memory) {
        uint256 seed = uint256(keccak256(abi.encode(id)));
        string[5] memory inks = ["#f34c22", "#1350db", "#8238c8", "#008772", "#e32665"];
        return bytes(string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">',
            '<path fill="#f7efdc" d="M0 0h400v400H0z"/>',
            '<g transform="rotate(', Strings.toString((seed >> 8) % 360), ' 200 200)">',
            '<path fill="', inks[seed % inks.length], '" d="M44 200a156 156 0 0 1 312 0z"/>',
            '<circle fill="#181712" cx="', Strings.toString(132 + (seed >> 24) % 137), '" cy="143" r="38"/>',
            '<path fill="none" stroke="#181712" stroke-width="14" d="',
            'M54 200a146 146 0 0 0 292 0M80 200a120 120 0 0 0 240 0',
            'M106 200a94 94 0 0 0 188 0M132 200a68 68 0 0 0 136 0',
            'M158 200a42 42 0 0 0 84 0M184 200a16 16 0 0 0 32 0"/></g></svg>'
        ));
    }
}
