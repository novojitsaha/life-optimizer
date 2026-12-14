// Web APIs the AI SDK's chat stream needs that React Native lacks
// (https://ai-sdk.dev/docs/getting-started/expo).
import { Platform } from "react-native";
import structuredClone from "@ungap/structured-clone";

if (Platform.OS !== "web") {
	const setup = async () => {
		// @ts-expect-error -- untyped React Native internal, as in the AI SDK's Expo guide
		const { polyfillGlobal } = (await import("react-native/Libraries/Utilities/PolyfillFunctions")) as { polyfillGlobal: (name: string, get: () => unknown) => void };
		const { TextEncoderStream, TextDecoderStream } = await import("@stardazed/streams-text-encoding");
		if (!("structuredClone" in globalThis)) polyfillGlobal("structuredClone", () => structuredClone);
		polyfillGlobal("TextEncoderStream", () => TextEncoderStream);
		polyfillGlobal("TextDecoderStream", () => TextDecoderStream);
	};
	void setup();
}
export {};
