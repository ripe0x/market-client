import { shortAddress, type ApiOrder } from "@market/protocol";
import { Table, HeaderRow, HeaderCell, Row, TableFooter, TokenCell } from "@/components/ui";
import { shortId } from "@/lib/orderDisplay";
import { cx } from "@/lib/cx";
import common from "./common.module.css";
import { PriceCell } from "./PriceCell";

const COLS = "minmax(0,1.3fr) minmax(0,1.6fr) minmax(0,1fr) minmax(0,1fr) 88px";

// Screen 03 listings (README): Token (#id) | Price ↑ | Last sale | Seller | Buy.
export function CollectionListingsTable({
  orders,
  now,
  moreLabel,
  moreHref,
}: {
  orders: ApiOrder[];
  now: bigint;
  moreLabel?: string;
  moreHref?: string;
}) {
  return (
    <Table>
      <HeaderRow columns={COLS}>
        <HeaderCell>NFT</HeaderCell>
        <HeaderCell sorted="asc">Price</HeaderCell>
        <HeaderCell align="right">Last sale</HeaderCell>
        <HeaderCell align="right">Owner</HeaderCell>
        <HeaderCell />
      </HeaderRow>
      {orders.map((o) => {
        const href = `/c/${o.nft}/${o.tokenId}`;
        return (
          <Row key={o.address} columns={COLS}>
            <TokenCell nft={o.nft} tokenId={o.tokenId} title={`#${shortId(o.tokenId ?? "")}`} href={href} />
            <PriceCell order={o} now={now} />
            <span className={common.right}>—</span>
            <span className={cx(common.right, common.monoMeta)}>{shortAddress(o.owner)}</span>
            <a href={href} className={common.pill}>
              Buy
            </a>
          </Row>
        );
      })}
      <TableFooter note="Prices shown are payable at the current block." moreLabel={moreLabel} moreHref={moreHref} />
    </Table>
  );
}
