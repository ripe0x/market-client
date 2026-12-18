// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {Test} from "forge-std/Test.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {IERC721Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {MarketPrints} from "../src/MarketPrints.sol";

contract MarketPrintsTest is Test {
    MarketPrints private prints;
    address private constant ARTIST = address(0xA11CE);
    address private constant MINTER = address(0xB0B);
    address private constant BUYER = address(0xBEA);

    function setUp() public {
        vm.prank(ARTIST);
        prints = new MarketPrints();
    }

    function testMintTransferReturnAndRoyalty() public {
        assertTrue(prints.supportsInterface(0x80ac58cd));
        assertTrue(prints.supportsInterface(0x2a55205a));
        assertEq(prints.totalSupply(), 0);
        vm.prank(MINTER);
        assertEq(prints.mint(), 1);
        assertEq(prints.ownerOf(1), MINTER);
        vm.prank(BUYER);
        assertEq(prints.mint(), 2);
        assertEq(prints.ownerOf(2), BUYER);
        assertEq(prints.totalSupply(), 2);
        vm.prank(MINTER);
        prints.safeTransferFrom(MINTER, BUYER, 1);
        assertEq(prints.balanceOf(BUYER), 2);
        (address receiver, uint256 amount) = prints.royaltyInfo(1, 0.01 ether);
        assertEq(receiver, ARTIST);
        assertEq(amount, 0.0005 ether);
        vm.prank(BUYER);
        prints.safeTransferFrom(BUYER, MINTER, 1);
        assertEq(prints.ownerOf(1), MINTER);
        assertEq(prints.balanceOf(BUYER), 1);
        assertEq(address(prints).balance, 0);
    }

    function testRejectedMintLeavesNoSupplyOrPayment() public {
        vm.deal(MINTER, 1 wei);
        vm.prank(MINTER);
        (bool success,) = address(prints).call{value: 1 wei}(abi.encodeCall(prints.mint, ()));
        assertFalse(success);
        assertEq(MINTER.balance, 1 wei);
        assertEq(address(prints).balance, 0);
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721InvalidReceiver.selector, address(this)));
        prints.mint();
        assertEq(prints.totalSupply(), 0);
    }

    function testOnchainImageAndMetadata() public {
        vm.expectRevert(abi.encodeWithSelector(IERC721Errors.ERC721NonexistentToken.selector, 1));
        prints.tokenURI(1);
        vm.startPrank(MINTER);
        prints.mint();
        prints.mint();
        vm.stopPrank();
        string memory first = prints.tokenURI(1);
        string memory json = _decode(first, "data:application/json;base64,");
        assertEq(vm.parseJsonString(json, ".name"), "Market Print #1");
        string memory image = vm.parseJsonString(json, ".image");
        assertTrue(vm.contains(_decode(image, "data:image/svg+xml;base64,"), "</svg>"));
        assertNotEq(image, vm.parseJsonString(_decode(prints.tokenURI(2), "data:application/json;base64,"), ".image"));
        vm.prank(MINTER);
        prints.transferFrom(MINTER, BUYER, 1);
        assertEq(prints.tokenURI(1), first);
    }

    function _decode(string memory input, string memory prefix) private pure returns (string memory) {
        assertEq(vm.indexOf(input, prefix), 0);
        return string(Base64.decode(vm.replace(input, prefix, "")));
    }
}
