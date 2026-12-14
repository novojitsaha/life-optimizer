import { useState } from "react";

/**
 * Runs `reset` during render when any of `deps` changes (not on the first
 * render). This is React's "adjust state when a prop changes" pattern, used
 * instead of an effect that copies props into state.
 */
export function useOnChange(deps: unknown[], reset: () => void) {
	const [prev, setPrev] = useState(deps);
	if (prev.length !== deps.length || prev.some((d, i) => !Object.is(d, deps[i]))) {
		setPrev(deps);
		reset();
	}
}
