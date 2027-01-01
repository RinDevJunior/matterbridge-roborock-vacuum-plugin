/**
 * Timeout and interval constants for network operations.
 * @module constants/timeouts
 */

/**
 * Delay before manual reconnect is triggered if MQTT auto-reconnect fails (30 seconds).
 */
export const MANUAL_RECONNECT_DELAY_MS = 30000;

/**
 * Quiet period that ends an outage for email notifications (60 seconds).
 * Longer than the MQTT connect timeout (30 seconds), so failed reconnect attempts stay in one outage.
 */
export const OUTAGE_EMAIL_QUIET_PERIOD_MS = 60000;

/**
 * Timeout for synchronous message requests (10 seconds).
 * If no response is received within this time, the request fails.
 */
export const MESSAGE_TIMEOUT_MS = 10000;

/**
 * Delay before attempting to reconnect after disconnection (10 seconds).
 */
export const RECONNECT_DELAY_MS = 10000;

/**
 * Interval for forcing an MQTT reconnect to avoid silently stale connections (60 minutes).
 */
export const MQTT_FORCE_RECONNECT_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Wait time after repeated MQTT auth errors before reconnecting (60 minutes).
 */
export const AUTH_ERROR_BACKOFF_MS = 60 * 60 * 1000;

/**
 * Minimum time between verification code requests (15 minutes).
 * Rate limiting for 2FA code generation.
 */
export const VERIFICATION_CODE_RATE_LIMIT_MS = 15 * 60 * 1000;

/**
 * Default refresh interval for home data requests (60 seconds).
 */
export const DEFAULT_REFRESH_INTERVAL_SECONDS = 60;

/**
 * Minimum allowed refresh interval for home data requests (30 seconds).
 */
export const MIN_REFRESH_INTERVAL_SECONDS = 30;

/**
 * Small buffer added to refresh interval to prevent timing conflicts (100ms).
 */
export const REFRESH_INTERVAL_BUFFER_MS = 100;

/**
 * Maximum retry count for failed connections.
 */
export const MAX_RETRY_COUNT = 10;

/**
 * Timeout for hello/ping response from device (10 seconds).
 */
export const HELLO_RESPONSE_TIMEOUT_MS = 10000;

/**
 * Delay between connection retry attempts (100ms).
 */
export const CONNECTION_RETRY_DELAY_MS = 100;

/**
 * Maximum number of connection attempts before timeout (300 attempts, 30 seconds in total).
 */
export const MAX_CONNECTION_ATTEMPTS = 300;

/**
 * First delay before retrying a lost local connection or a missing robot IP (5 seconds). Doubles on each retry.
 */
export const LOCAL_RECONNECT_MIN_DELAY_MS = 5000;

/**
 * Upper bound for the local reconnect delay (5 minutes).
 */
export const LOCAL_RECONNECT_MAX_DELAY_MS = 5 * 60 * 1000;

/**
 * Multiplier for MQTT refresh interval (500ms).
 */
export const MQTT_REFRESH_INTERVAL_MULTIPLIER = 500;

/**
 * Multiplier for local network refresh interval (1000ms).
 */
export const LOCAL_REFRESH_INTERVAL_MULTIPLIER = 1000;

/**
 * Refresh interval for consumable (filter) status polling (6 hours).
 * Rated life spans hundreds of hours, so frequent polling is unnecessary.
 */
export const CONSUMABLE_STATUS_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Number of consecutive failures before entering backoff mode (5 failures).
 */
export const FAILURE_THRESHOLD = 5;

/**
 * Backoff delay after consecutive failures (30 minutes).
 */
export const BACKOFF_DELAY_MS = 30 * 60 * 1000;

/**
 * Polling interval during burst mode after a vacuum command is triggered (10 seconds).
 */
export const BURST_POLLING_INTERVAL_MS = 10000;

/**
 * Minimum gap between two status requests to the same vacuum (2.5 seconds).
 */
export const MIN_STATUS_REQUEST_GAP_MS = 2500;

/**
 * Threshold for watchdog to log an error if no update received (5 minutes).
 */
export const WATCHDOG_THRESHOLD_MS = 5 * 60 * 1000;

/**
 * Interval for watchdog checks (1 minute).
 */
export const WATCHDOG_CHECK_INTERVAL_MS = 60 * 1000;

/**
 * Grace window after a run-start progress seed during which an Idle-coded status keeps the seed (30 seconds).
 * The robot can report an Idle code before its operationalState turns active.
 */
export const RUN_START_SEED_GRACE_MS = 30 * 1000;

/** Polls allowed for a map switch to show on the robot (10 attempts). */
export const MAP_SWITCH_CONFIRM_ATTEMPTS = 10;

/** Delay between map switch confirmation polls (1 second). */
export const MAP_SWITCH_CONFIRM_INTERVAL_MS = 1000;

/** Wait before switching back after an unconfirmed map switch, so a late-loading map settles (5 seconds). */
export const MAP_SWITCH_SETTLE_DELAY_MS = 5000;

/** Shortest gap between two map requests for one vacuum (10 seconds). */
export const V1_MAP_REQUEST_MIN_INTERVAL_MS = 10_000;
