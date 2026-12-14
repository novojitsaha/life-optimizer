// Secrets and optional vars that `wrangler types` doesn't see (set with
// `wrangler secret put` or in .dev.vars).
interface Env {
	/** Apify API token for the Albert Heijn catalogue (meals). */
	APIFY_TOKEN?: string;
	/** Apify actor for AH search; default harvestedge~dutch-supermarkets-all-11 (asked for AH only). */
	APIFY_AH_ACTOR?: string;
}
declare namespace Cloudflare {
	interface Env {
		/** Apify API token for the Albert Heijn catalogue (meals). */
		APIFY_TOKEN?: string;
		/** Apify actor for AH search; default harvestedge~dutch-supermarkets-all-11 (asked for AH only). */
		APIFY_AH_ACTOR?: string;
	}
}
