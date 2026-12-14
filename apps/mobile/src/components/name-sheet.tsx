// A sheet that asks for one line of text (rename, split off).
import { useEffect, useState } from "react";
import { Field, Sheet, Txt } from "@/ui";
import { showError } from "@/lib/notify";

export function NameSheet({ visible, title, description, initial, onClose, onSave, placeholder }: { visible: boolean; title: string; description?: string; initial: string; onClose: () => void; onSave: (value: string) => Promise<void>; placeholder?: string }) {
	const [value, setValue] = useState(initial);
	useEffect(() => {
		if (visible) setValue(initial);
	}, [visible, initial]);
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
