# Mainnet index alerts

Grafana Cloud reads Fly's metrics and emails when the index or its database is in trouble. Two outside checks cover the case where Fly's metrics are down too.

**Price, checked December 31, 2026:** the [free plan](https://grafana.com/pricing/) is $0 with no credit card. It includes 3 users and 100,000 API checks a month. This setup uses about 30,240. Fly currently [doesn't charge](https://fly.io/docs/monitoring/metrics/) for its metrics.

## What it watches

| Alert | Fires when |
|---|---|
| `IndexHeadStalled` | The newest indexed block is over 5 minutes old, for 2 minutes |
| `IndexerNotReporting` | The indexer sends no metrics for 5 minutes |
| `DatabaseNotReporting` | Postgres stops answering its metrics queries for 3 minutes |
| `DatabaseMemoryLow` | Under 15% of memory is available for 5 minutes, about 145 MB of 1 GB |
| `DatabaseReadingHeavily` | Over 10 MB/s is read from disk for 5 minutes |
| `DatabaseDiskFilling` | The disk is over 70% full for 15 minutes |

The rules are in [alerts.yaml](alerts.yaml).

## Setup

1. **Deploy the `[metrics]` section** of [fly.mainnet.toml](fly.mainnet.toml). Until then `IndexerNotReporting` fires constantly and `IndexHeadStalled` can't fire. The indexer restarts during a deploy.

2. **Create a free account** at [grafana.com](https://grafana.com/auth/sign-up/create-user).

3. **Create a read-only Fly token.** It can read every app in the organization, not only this one, and expires after a year. The command prints a secret, so paste it straight into Grafana in the next step.

   ```bash
   fly tokens create readonly --org personal --name grafana-alerts --expiry 8760h
   ```

4. **Add the data source.** In Connections, add a Prometheus data source:
   - Name: `Fly`
   - URL: `https://api.fly.io/prometheus/personal/`
   - Authentication: none
   - HTTP header: `Authorization`, with the whole token as its value, including `FlyV1 ` at the start

   Choose **Save & test**.

5. **Set the email address.** In Alerting, open Contact points, edit the default one, enter the address and send a test. Check that it arrives.

6. **Import the rules.** In Alerting, open Alert rules and choose **Import to Grafana-managed rules**, or **More**, then **Import alert rules**. Select **Prometheus YAML file**, upload `alerts.yaml`, choose the `Fly` data source and a new folder named `Market`. All six should show as Normal within a few minutes.

7. **Add two outside checks.** In Testing & synthetics, create two HTTP checks, each from one location. Keep the **Failed Checks** alert on and set it to 2 failures in 15 minutes.

   | Check | URL | Frequency | Timeout |
   |---|---|---|---|
   | Index | `https://market-indexer-mainnet.fly.dev/v1?limit=1` | 2 minutes | 10 seconds |
   | Site | `https://market.ripe.wtf` | 5 minutes | 10 seconds |

8. **Test one rule from start to finish.** Change the `DatabaseDiskFilling` threshold from 70 to 10, wait about 20 minutes for the email, then change it back.

## When an alert arrives

Start with the database:

```bash
fly checks list -a market-indexer-sepolia-db
```

```bash
fly logs -a market-indexer-mainnet --no-tail
```

If the database checks fail, save its logs before restarting anything. The indexer retries and restarts on its own once Postgres answers.

## Evidence and limits

The four database rules were replayed over Fly's metrics from December 21 to 31, 2026. They caught all three database stalls and raised no other alerts.

| Stall | `DatabaseNotReporting` would have fired |
|---|---|
| December 22 | 05:04 UTC |
| December 30 | 03:44 UTC, 3 minutes after health checks failed |
| December 31 | 16:54 UTC, 4 minutes after health checks failed |

- The two index rules have no production history yet. Locally, the block time metric kept aging while Postgres was stopped and recovered afterward.
- Grafana's import and email delivery are untested until the account exists.
- Grafana's public pages didn't say whether the free plan limits alert rules, what happens above its limits, or whether idle accounts are paused.
