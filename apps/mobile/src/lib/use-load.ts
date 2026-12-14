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
	// The caller lists fn's inputs in deps, like useEffect.
	// eslint-disable-next-line react-hooks/exhaustive-deps, react-hooks/use-memo
	const run = useCallback(fn, deps);

	// Fetches without touching state before the first await, so the mount
	// effect below doesn't set state synchronously.
	const fetchData = useCallback(() => {
		const id = ++seq.current;
		return Promise.resolve()
			.then(run)
			.then(
				(result) => {
					if (id !== seq.current) return;
					setDataState(result);
					setError(null);
					setLoading(false);
				},
				(e: Error) => {
					if (id !== seq.current) return;
					setError(e);
					setLoading(false);
				},
			);
	}, [run]);

	const reload = useCallback(async () => {
		setLoading(true);
		await fetchData();
	}, [fetchData]);

	const refresh = useCallback(async () => {
		setRefreshing(true);
		await reload();
		setRefreshing(false);
	}, [reload]);

	useEffect(() => {
		void fetchData();
	}, [fetchData]);

	const setData = useCallback((next: T | ((prev: T | undefined) => T)) => {
		setDataState((prev) => (typeof next === "function" ? (next as (p: T | undefined) => T)(prev) : next));
	}, []);

	return { data, error, loading, refreshing, reload, refresh, setData };
}
