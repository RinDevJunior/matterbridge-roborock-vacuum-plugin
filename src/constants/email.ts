/**
 * Email (SMTP) notification constants.
 * @module constants/email
 */

/**
 * Default SMTP port (submission with STARTTLS).
 */
export const DEFAULT_SMTP_PORT = 587;

/**
 * Lowest valid SMTP port number.
 */
export const MIN_SMTP_PORT = 1;

/**
 * Highest valid SMTP port number.
 */
export const MAX_SMTP_PORT = 65535;

/**
 * Server settings filled in for a known email provider. Both use STARTTLS on port 587.
 * A provider that is not listed ('other' or unset) uses the typed settings.
 */
export const SMTP_PROVIDER_PRESETS: ReadonlyMap<
	string,
	Readonly<{ smtpHost: string; smtpPort: number; smtpSecure: boolean }>
> = new Map([
	['gmail', { smtpHost: 'smtp.gmail.com', smtpPort: DEFAULT_SMTP_PORT, smtpSecure: false }],
	['icloud', { smtpHost: 'smtp.mail.me.com', smtpPort: DEFAULT_SMTP_PORT, smtpSecure: false }],
]);
