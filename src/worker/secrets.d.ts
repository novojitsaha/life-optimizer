// Secrets and optional vars that `wrangler types` doesn't see (set with
// `wrangler secret put` or in .dev.vars).
interface Env {
	/** Apify API token for the Albert Heijn catalogue (meals). */
	APIFY_TOKEN?: string;
	/** Apify actor for AH search; default studio-amba~albert-heijn-scraper. */
	APIFY_AH_ACTOR?: string;
	/** Apify actor for the weekly AH import; default chipendale~albert-heijn-products. */
	APIFY_AH_CATALOGUE_ACTOR?: string;
	/** Comma-separated AH taxonomy slugs for the weekly import. */
	APIFY_AH_TAXONOMIES?: string;
}
declare namespace Cloudflare {
	interface Env {
		/** Apify API token for the Albert Heijn catalogue (meals). */
		APIFY_TOKEN?: string;
		/** Apify actor for AH search; default studio-amba~albert-heijn-scraper. */
		APIFY_AH_ACTOR?: string;
		/** Apify actor for the weekly AH import; default chipendale~albert-heijn-products. */
		APIFY_AH_CATALOGUE_ACTOR?: string;
		/** Comma-separated AH taxonomy slugs for the weekly import. */
		APIFY_AH_TAXONOMIES?: string;
	}
}
