// Tiny data-loading hook: the screens fetch with the API functions and
// pull-to-refresh reloads. Keeps the last data while reloading.
import { useCallback, useEffect, useRef, useState } from "react";

export interface Load<T> {
	data: T | undefined;
	error: Error | null;
	loading: boolean;
	/** True while a pull-to-refresh reload runs. */
	refreshing: boolean;
	reload: () => Promise<void>;
	refresh: () => Promise<void>;
	setData: (next: T | ((prev: T | undefined) => T)) => void;
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []): Load<T> {
	const [data, setDataState] = useState<T>();
	const [error, setError] = useState<Error | null>(null);
	const [loading, setLoading] = useState(true);
	const [refreshing, setRefreshing] = useState(false);
	const seq = useRef(0);
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const run = useCallback(fn, deps);

	const reload = useCallback(async () => {
		const id = ++seq.current;
		setLoading(true);
		try {
			const result = await run();
			if (id === seq.current) {
				setDataState(result);
				setError(null);
			}
		} catch (e) {
			if (id === seq.current) setError(e as Error);
		} finally {
			if (id === seq.current) setLoading(false);
		}
	}, [run]);

	const refresh = useCallback(async () => {
		setRefreshing(true);
		await reload();
		setRefreshing(false);
	}, [reload]);

	useEffect(() => {
		void reload();
	}, [reload]);

	const setData = useCallback((next: T | ((prev: T | undefined) => T)) => {
		setDataState((prev) => (typeof next === "function" ? (next as (p: T | undefined) => T)(prev) : next));
	}, []);

	return { data, error, loading, refreshing, reload, refresh, setData };
}
