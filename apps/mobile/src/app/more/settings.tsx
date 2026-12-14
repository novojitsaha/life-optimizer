// Server address, the Cloudflare Access service token, and the life settings
// (time zone, first day of the week).
import { Stack } from "expo-router";
import { useState } from "react";
import { getLifeSettings, updateLifeSettings } from "@/lib/api";
import { DEFAULT_BASE_URL, saveConfig, useConfig } from "@/lib/config";
import { attempt, showError, success } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { Button, Card, Field, Segmented, Screen, Txt, VStack } from "@/ui";
import { useOnChange } from "@/lib/use-on-change";

export default function SettingsScreen() {
	const { config } = useConfig();
	const [baseUrl, setBaseUrl] = useState(config.baseUrl);
	const [clientId, setClientId] = useState(config.clientId);
	const [clientSecret, setClientSecret] = useState(config.clientSecret);
	const [status, setStatus] = useState<string | null>(null);
	const life = useLoad(() => getLifeSettings(), [config]);
	const [tz, setTz] = useState("");
	useOnChange([life.data], () => setTz(life.data?.timezone ?? ""));

	const save = async () => {
		await saveConfig({ baseUrl, clientId: clientId.trim(), clientSecret: clientSecret.trim() });
		setStatus("Checking…");
		try {
			const s = await getLifeSettings();
			setStatus(`Connected. Today is ${s.today} in ${s.timezone}.`);
			success();
		} catch (e) {
			setStatus((e as Error).message);
		}
	};

	return (
		<>
			<Stack.Screen options={{ title: "Settings" }} />
			<Screen>
				<Card style={{ gap: 12 }}>
					<Txt variant="heading">Server</Txt>
					<Txt variant="small" muted>
						The app talks to the same Worker as the web app. It sits behind Cloudflare Access, so the phone sends an Access service token: create one under Zero Trust → Access → Service credentials, and add a Service Auth policy for it to
						the app’s Access application.
					</Txt>
					<Field label="Server address" value={baseUrl} onChangeText={setBaseUrl} placeholder={DEFAULT_BASE_URL} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
					<Field label="Client ID" value={clientId} onChangeText={setClientId} placeholder="….access" autoCapitalize="none" autoCorrect={false} />
					<Field label="Client secret" value={clientSecret} onChangeText={setClientSecret} secureTextEntry autoCapitalize="none" autoCorrect={false} hint="Stored in the device keychain." />
					<Button title="Save and test" onPress={save} />
					{status && <Txt variant="small">{status}</Txt>}
				</Card>
				{life.data && (
					<Card style={{ gap: 12 }}>
						<Txt variant="heading">Calendar and habits</Txt>
						<Field label="Time zone" value={tz} onChangeText={setTz} autoCapitalize="none" autoCorrect={false} hint="An IANA name such as Europe/Amsterdam. Days, habits and events use it." />
						<Button
							title="Save time zone"
							variant="secondary"
							disabled={!tz.trim() || tz === life.data.timezone}
							onPress={() => attempt(() => updateLifeSettings({ timezone: tz.trim() })).then((ok) => void (ok && (success(), life.reload())))}
						/>
						<VStack gap={6}>
							<Txt variant="small" muted>
								Weeks start on
							</Txt>
							<Segmented
								value={life.data.week_start}
								onChange={(v) => void updateLifeSettings({ week_start: v }).then(() => life.reload(), showError)}
								options={[
									{ value: "monday", label: "Monday" },
									{ value: "sunday", label: "Sunday" },
								]}
							/>
						</VStack>
					</Card>
				)}
			</Screen>
		</>
	);
}
