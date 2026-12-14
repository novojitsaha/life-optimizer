// A sheet that asks for one line of text (rename, split off).
import { useState } from "react";
import { Field, Sheet, Txt } from "@/ui";
import { showError } from "@/lib/notify";
import { useOnChange } from "@/lib/use-on-change";

export function NameSheet({ visible, title, description, initial, onClose, onSave, placeholder }: { visible: boolean; title: string; description?: string; initial: string; onClose: () => void; onSave: (value: string) => Promise<void>; placeholder?: string }) {
	const [value, setValue] = useState(initial);
	useOnChange([visible, initial], () => {
		if (visible) setValue(initial);
	});
	return (
		<Sheet
			visible={visible}
			title={title}
			onClose={onClose}
			action={{
				title: "Save",
				disabled: !value.trim(),
				onPress: async () => {
					try {
						await onSave(value.trim());
					} catch (e) {
						showError(e);
					}
				},
			}}
		>
			{description && (
				<Txt variant="small" muted>
					{description}
				</Txt>
			)}
			<Field value={value} onChangeText={setValue} autoFocus placeholder={placeholder} />
		</Sheet>
	);
}
