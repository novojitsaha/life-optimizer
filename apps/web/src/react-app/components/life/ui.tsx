// UI SDK parts styled to match the app's shadcn/ui look (AGENTS.md: new
// interactive pieces are built with UI SDK and the existing Tailwind tokens).
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { NumberInput, NumberInputControl, NumberInputDecrement, NumberInputGroup, NumberInputIncrement } from "@ui-sdk/react/number-input";
import { Select, SelectContent, SelectItem, SelectItemIndicator, SelectTrigger, SelectValue } from "@ui-sdk/react/select";
import { Check, ChevronDown, Minus, Plus } from "lucide-react";
import type { ComponentProps } from "react";
import type { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ButtonProps = ComponentProps<typeof SdkButton> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant = "default", size = "default", ...props }: ButtonProps) {
	return <SdkButton className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export const popupClass =
	"z-50 min-w-40 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none data-starting-style:opacity-0 data-ending-style:opacity-0 transition-opacity";

export const menuItemClass =
	"flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-none select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground";

export const inputClass =
	"h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30";

export const labelClass = "text-sm font-medium";

export const segmentedClass = "relative isolate inline-flex max-w-full rounded-xl border bg-muted/80 p-1 text-sm";
export const segmentedItemClass =
	"rounded-lg px-2 py-1 text-[13px] font-medium text-muted-foreground sm:px-3 sm:text-sm hover:text-foreground outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:text-foreground";
export const segmentedIndicatorClass =
	"absolute -z-10 top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-lg bg-card shadow-sm transition-all duration-200 not-data-visible:hidden data-[activation-direction=none]:transition-none";

export const dialogBackdropClass = "fixed inset-0 z-50 bg-black/30 backdrop-blur-[2px] transition-opacity data-starting-style:opacity-0 data-ending-style:opacity-0";
export const dialogContentClass =
	"fixed top-1/2 left-1/2 z-50 grid max-h-[90vh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-xl border bg-background p-5 shadow-lg outline-none transition-all data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0";

export function TextField({ label, value, onChange, placeholder, required, autoFocus, description }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; required?: boolean; autoFocus?: boolean; description?: string }) {
	return (
		<Field className="grid gap-1.5">
			<FieldLabel className={labelClass}>{label}</FieldLabel>
			<Input value={value} onChange={(e) => onChange(e.currentTarget.value)} placeholder={placeholder} required={required} autoFocus={autoFocus} className={inputClass} />
			{description && <FieldDescription className="text-xs text-muted-foreground">{description}</FieldDescription>}
			<FieldError className="text-xs text-destructive" />
		</Field>
	);
}

export function NumberField({ label, value, onChange, min, max, step, description }: { label: string; value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; description?: string }) {
	return (
		<Field className="grid gap-1.5">
			<FieldLabel className={labelClass}>{label}</FieldLabel>
			<NumberInput value={value} onValueChange={(v) => onChange(v)} min={min} max={max} step={step}>
				<NumberInputGroup className="flex h-8 items-center rounded-lg border border-input focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
					<NumberInputDecrement aria-label={`Decrease ${label}`} className="flex h-full w-8 items-center justify-center rounded-l-lg outline-none hover:bg-muted">
						<Minus className="size-3.5" />
					</NumberInputDecrement>
					<NumberInputControl className="h-full min-w-0 flex-1 bg-transparent text-center text-sm tabular-nums outline-none" />
					<NumberInputIncrement aria-label={`Increase ${label}`} className="flex h-full w-8 items-center justify-center rounded-r-lg outline-none hover:bg-muted">
						<Plus className="size-3.5" />
					</NumberInputIncrement>
				</NumberInputGroup>
			</NumberInput>
			{description && <FieldDescription className="text-xs text-muted-foreground">{description}</FieldDescription>}
		</Field>
	);
}

export function SelectField<T extends string>({
	label,
	value,
	onChange,
	options,
	placeholder,
	inline,
	disabled,
}: {
	label: string;
	value: T | null;
	onChange: (v: T | null) => void;
	options: { value: T; label: string }[];
	placeholder?: string;
	/** Label beside the trigger instead of above it, for toolbars. */
	inline?: boolean;
	disabled?: boolean;
}) {
	return (
		<Field className={inline ? "flex items-center gap-2" : "grid gap-1.5"}>
			<FieldLabel className={cn(labelClass, inline && "shrink-0 font-normal text-muted-foreground")}>{label}</FieldLabel>
			<Select value={value} onValueChange={(v) => onChange((v as T | null) ?? null)} placeholder={placeholder} disabled={disabled}>
				<SelectTrigger className={cn(inputClass, "flex items-center justify-between gap-2 text-left disabled:opacity-50", inline && "w-40")}>
					<SelectValue className="truncate data-placeholder:text-muted-foreground" />
					<ChevronDown className="size-4 shrink-0 text-muted-foreground" />
				</SelectTrigger>
				<SelectContent sideOffset={4} className={cn(popupClass, "max-h-(--available-height) w-(--anchor-width) overflow-y-auto")}>
					{options.map((o) => (
						<SelectItem key={o.value} value={o.value} className={cn(menuItemClass, "justify-between")}>
							{o.label}
							<SelectItemIndicator>
								<Check className="size-4" />
							</SelectItemIndicator>
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Field>
	);
}
