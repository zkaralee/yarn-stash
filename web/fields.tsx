import { useId } from "react";
import type { ComponentProps, ReactNode } from "react";

type FieldProps = Omit<ComponentProps<"input">, "onChange" | "value"> & {
	label: string;
	value: string;
	onChange: (value: string) => void;
	/** Values used before, offered while typing. */
	suggestions?: Array<string>;
	wide?: boolean;
};

export function Field({ label, value, onChange, suggestions, wide, ...input }: FieldProps) {
	const id = useId();
	return (
		<label className={wide ? "field wide" : "field"}>
			<span>{label}</span>
			<input
				autoComplete="off"
				{...input}
				value={value}
				onChange={(event) => onChange(event.target.value)}
				list={suggestions && id}
			/>
			{suggestions && (
				<datalist id={id}>
					{suggestions.map((suggestion) => (
						<option key={suggestion} value={suggestion} />
					))}
				</datalist>
			)}
		</label>
	);
}

type ChoiceProps = {
	legend: string;
	options: Array<{ value: string; label: string }>;
	value: string;
	onChange: (value: string) => void;
};

/** One of a few, all visible. A saved value that isn't on the list stays selectable. */
export function Choice({ legend, options, value, onChange }: ChoiceProps) {
	const name = useId();
	const known = options.some((option) => option.value === value);
	const all = known ? options : [...options, { value, label: value }];
	return (
		<fieldset className="choice wide">
			<legend>{legend}</legend>
			{all.map((option) => (
				<label key={option.value} className="chip">
					<input
						type="radio"
						name={name}
						checked={option.value === value}
						onChange={() => onChange(option.value)}
					/>
					{option.label}
				</label>
			))}
		</fieldset>
	);
}

type ManyProps = {
	legend: string;
	options: Array<{ value: string; label: ReactNode }>;
	values: Array<string>;
	onChange: (values: Array<string>) => void;
	empty?: string;
};

/** Any number of them. */
export function ChooseMany({ legend, options, values, onChange, empty }: ManyProps) {
	return (
		<fieldset className="choice wide">
			<legend>{legend}</legend>
			{options.length === 0 && <p className="soft">{empty}</p>}
			{options.map((option) => (
				<label key={option.value} className="chip">
					<input
						type="checkbox"
						checked={values.includes(option.value)}
						onChange={(event) =>
							onChange(
								event.target.checked
									? [...values, option.value]
									: values.filter((value) => value !== option.value),
							)
						}
					/>
					{option.label}
				</label>
			))}
		</fieldset>
	);
}
