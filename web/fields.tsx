import { useId, useState } from "react";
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
	options: Array<{ value: string; label: ReactNode; search?: string }>;
	values: Array<string>;
	onChange: (values: Array<string>) => void;
	empty?: string;
	/** Names a search box, which shows once there are many options. */
	searchLabel?: string;
};

const MANY = 8;

/** Any number of them. The chosen ones stay in sight whatever the search. */
export function ChooseMany(props: ManyProps) {
	const { legend, options, values, onChange, empty, searchLabel } = props;
	const [search, setSearch] = useState("");
	const words = search.toLowerCase().split(/\s+/).filter(Boolean);
	const shown = options.filter(
		(option) =>
			values.includes(option.value) ||
			words.every((word) => (option.search ?? "").toLowerCase().includes(word)),
	);
	return (
		<fieldset className="choice wide">
			<legend>{legend}</legend>
			{options.length === 0 && <p className="soft">{empty}</p>}
			{searchLabel && options.length > MANY && (
				<input
					type="search"
					aria-label={searchLabel}
					placeholder={searchLabel}
					value={search}
					onChange={(event) => setSearch(event.target.value)}
					onKeyDown={(event) => {
						// Enter would save the whole form.
						if (event.key === "Enter") {
							event.preventDefault();
						}
					}}
				/>
			)}
			{options.length > 0 && shown.length === 0 && <p className="soft">Nothing matches.</p>}
			{shown.map((option) => (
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
