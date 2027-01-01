// Navigation can open an editor only after a click in this tab. Never take
// amounts, recipients, order details or permission to transact from a URL.
export type TradeIntent = "list" | "edit" | "cancel" | "accept" | "collect" | "offer" | "cancelOffer" | "use";
let pending: { id: string; intent: TradeIntent; release: string; time: number } | undefined;

function release() {
  return location.pathname.match(/^\/(1\.\d+(?:\.\d+)?)(?:\/|$)/)?.[1];
}

export function rememberIntent(id: string, intent: TradeIntent) {
  pending = { id, intent, release: release() ?? "", time: Date.now() };
}

export function takeIntent(id: string, intent: string | null) {
  const click = pending;
  pending = undefined;
  if (click && click.id === id && click.intent === intent && (!click.release || click.release === release()) &&
      Date.now() - click.time < 30_000) return click.intent;
}

export function backTo(value: string | null) {
  if (!value || value.length > 4096 || /[\\\x00-\x1f#]/.test(value)) return "/";
  const path = value.split("?")[0];
  return path && /^\/(?:actions|sell|offers|search|activity|collections|account|yours|positions|[ac]\/0x[0-9a-fA-F]{40}(?:\/\d{1,78})?)?$/.test(path)
    ? value : "/";
}
