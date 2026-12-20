"use client";
import { useId, useState, useRef, useEffect } from "react";
import { allCountries } from "country-region-data";
import {
  countries as facts,
  getEmojiFlag,
  type TCountryCode,
} from "countries-list";
import { getCountry } from "countries-and-timezones";
import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString as parse,
  type CountryCode,
} from "libphonenumber-js/max";
import {
  countries,
  currencies,
  zones,
  SearchSelect,
  zoneName,
  type Option,
} from "./options";

type Values = Record<string, string>;
const preferred: Values = {
  US: "America/New_York",
  CA: "America/Toronto",
  AU: "Australia/Sydney",
  NZ: "Pacific/Auckland",
  IN: "Asia/Kolkata",
  BR: "America/Sao_Paulo",
  MX: "America/Mexico_City",
  RU: "Europe/Moscow",
  ID: "Asia/Jakarta",
  CN: "Asia/Shanghai",
  ZA: "Africa/Johannesburg",
  GH: "Africa/Accra",
  IE: "Europe/Dublin",
  NG: "Africa/Lagos",
};
function localZones(code: string) {
  const list = getCountry(code)?.timezones || [];
  return Array.from(new Set([preferred[code], ...list].filter(Boolean)));
}
export function zoneOptions(country: string) {
  const local = localZones(country);
  return [
    ...local.map((code) => ({ code, label: zoneName(code) })),
    ...zones.filter((z) => !local.includes(z.code)),
  ];
}
export function suggested(country: string) {
  const currency =
    facts[country as TCountryCode]?.currency.find((c) =>
      currencies.some((o) => o.code === c),
    ) || "";
  return {
    country,
    zone: localZones(country)[0] || "",
    currency,
    units: ["GB", "US", "LR", "MM"].includes(country) ? "mi" : "km",
  };
}
const dialOptions: Option[] = getCountries()
  .map((code) => {
    const name =
      countries.find((c) => c.code === code)?.label ||
      new Intl.DisplayNames("en", { type: "region" }).of(code);
    const short =
      getEmojiFlag(code as TCountryCode) + " +" + getCountryCallingCode(code);
    return { code, label: short + " " + name, short };
  })
  .sort((a, b) =>
    a.label
      .slice(a.short.length)
      .localeCompare(b.label.slice(b.short.length), "en"),
  );
export const prettyPhone = (phone: string) =>
  parse(phone)?.formatInternational() || phone;
export function Phone({
  country = "",
  initial = "",
  label = "Phone",
  change,
}: {
  country?: string;
  initial?: string;
  label?: string;
  change?: (phone: string) => void;
}) {
  const [original] = useState(initial);
  const known = parse(original);
  const [override, dial] = useState(known?.country || ""),
    [raw, write] = useState(
      known?.isValid() ? known.formatNational() : original,
    ),
    [touched, touch] = useState(false);
  const code =
    override || (dialOptions.some((o) => o.code === country) ? country : "");
  const ref = useRef<HTMLInputElement>(null),
    id = useId();
  function read(value: string, region: string) {
    const num = parse(value.trim(), {
      defaultCountry: (region as CountryCode) || undefined,
      extract: false,
    });
    return num?.isValid() && !num.ext ? num : undefined;
  }
  const parsed = read(raw, code);
  const legacy = !!original && original === raw && !parsed && !change;
  const invalid = !!raw.trim() && !parsed && !legacy;
  const error = code
    ? "Enter a valid number for the selected calling code."
    : "Choose a calling code or paste an international number.";
  useEffect(() => {
    ref.current?.setCustomValidity(invalid ? error : "");
  }, [invalid, error]);
  function update(value: string, region: string) {
    const num = read(value, region);
    if (num?.country && value.trim().startsWith("+")) {
      dial(num.country);
      write(num.formatNational());
    } else {
      if (value.trim() && region) dial(region);
      write(value);
    }
    change?.(num?.number || "");
  }
  return (
    <div className="cs-phone" data-field="phone">
      <SearchSelect
        label="Calling code"
        value={code}
        options={dialOptions}
        optional
        select={(next) => {
          dial(next);
          update(raw, next || country);
        }}
      />
      <label htmlFor={id}>
        {label} (optional)
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          ref={ref}
          id={id}
          placeholder="National number"
          maxLength={40}
          value={raw}
          aria-invalid={invalid && touched}
          aria-describedby={invalid && touched ? id + "-error" : undefined}
          onChange={(e) => update(e.target.value, code)}
          onBlur={() => touch(true)}
          onInvalid={() => touch(true)}
        />
      </label>
      <input
        type="hidden"
        name="phone"
        value={parsed?.number || (legacy ? original : "")}
      />
      {invalid && touched && (
        <small role="alert" id={id + "-error"}>
          {error}
        </small>
      )}
    </div>
  );
}
export const bands = ["0–5 years", "6–10 years", "11–12 years", "13+ years"];
const unsure = "Not sure";
export function Programmes({
  value,
  change,
  name = "program",
  label = "Age programmes offered",
  allowUnsure = true,
  optional = true,
}: {
  value: string;
  change: (s: string) => void;
  name?: string;
  label?: string;
  allowUnsure?: boolean;
  optional?: boolean;
}) {
  const [query, search] = useState(""),
    ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Closing on blur can move the Save button between pointer down and click.
    function closeOutside(event: MouseEvent) {
      const menu = ref.current;
      if (
        menu?.open &&
        event.target instanceof Node &&
        !menu.contains(event.target)
      )
        menu.open = false;
    }
    document.addEventListener("click", closeOutside);
    return () => document.removeEventListener("click", closeOutside);
  }, []);
  const selected = value ? value.split(" | ") : [];
  const choices = [...bands, ...(allowUnsure ? [unsure] : [])];
  const options = choices.filter((k) =>
    k
      .toLowerCase()
      .replaceAll("–", "-")
      .includes(query.toLowerCase().replaceAll("–", "-")),
  );
  function toggle(k: string) {
    const current = selected.filter((s) => choices.includes(s));
    const next = current.includes(k)
      ? current.filter((s) => s !== k)
      : k === unsure
        ? [k]
        : [...current.filter((s) => s !== unsure), k];
    change(choices.filter((band) => next.includes(band)).join(" | "));
    search("");
  }
  return (
    <div className="cs-bands" role="group" aria-label={label}>
      <strong>
        {label}
        {optional ? " (optional)" : " *"}
      </strong>
      {name && <input type="hidden" name={name} value={value} />}
      <div aria-live="polite">
        {selected.map((s) => (
          <button
            key={s}
            type="button"
            className="light"
            aria-label={"Remove " + s}
            onClick={() => toggle(s)}
          >
            {s} ×
          </button>
        ))}
      </div>
      <details
        ref={ref}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            e.preventDefault();
            ref.current!.open = false;
            ref.current?.querySelector("summary")?.focus();
          }
        }}
      >
        <summary>
          {selected.length
            ? selected.join(", ")
            : "Choose " + label.toLowerCase()}
        </summary>
        <input
          type="search"
          aria-label="Search age programmes"
          placeholder="Search age programmes"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (options.length === 1) toggle(options[0]);
            }
          }}
        />
        {options.map((s) => (
          <label key={s}>
            <input
              type="checkbox"
              checked={selected.includes(s)}
              onChange={() => toggle(s)}
            />
            {s}
          </label>
        ))}
        {!options.length && <p>No matching programmes.</p>}
      </details>
    </div>
  );
}
export function LeadBands() {
  const [value, set] = useState("");
  return (
    <Programmes
      name="age_range"
      label="Age ranges"
      value={value}
      change={set}
    />
  );
}
export function Goal({
  agency,
  value,
  change,
}: {
  agency: boolean;
  value: string;
  change: (s: string) => void;
}) {
  const items = agency
    ? [
        "Acquire childcare clients",
        "Organise client onboarding",
        "Improve campaign reporting",
        "Scale client operations",
      ]
    : [
        "Generate more parent enquiries",
        "Increase enrolment",
        "Book more tours",
        "Improve follow-up",
        "Plan local advertising",
      ];
  return (
    <SearchSelect
      optional
      label="Primary growth goal"
      value={value}
      options={[...items, "Other / Not sure"].map((code) => ({
        code,
        label: code,
      }))}
      select={change}
    />
  );
}
const regionLabels: Values = {
  US: "State",
  CA: "Province or territory",
  NG: "State or FCT",
  AU: "State or territory",
  GB: "County or council area",
  IN: "State or union territory",
  ZA: "Province",
  BR: "State",
  JP: "Prefecture",
  IE: "County",
  AE: "Emirate",
};
const postcodes: Values = {
  US: "[0-9]{5}(-[0-9]{4})?",
  CA: "[A-Za-z][0-9][A-Za-z] ?[0-9][A-Za-z][0-9]",
  AU: "[0-9]{4}",
  NG: "[0-9]{6}",
  GB: "[A-Za-z]{1,2}[0-9A-Za-z]{1,2} ?[0-9][A-Za-z]{2}",
  IN: "[0-9]{6}",
};
export function ProfileFields({
  v,
  set,
  mode,
  tab,
  website,
}: {
  v: Values;
  set: (v: Values) => void;
  mode: "care" | "agency" | "settings" | "client";
  tab?: string;
  website?: React.ReactNode;
}) {
  const country = v.country || "";
  const required = mode === "care",
    settings = mode === "settings";
  const update = (key: string) => (value: string) =>
    set({ ...v, [key]: value });
  const regions: Option[] = (
    allCountries.find((c) => c[1] === country)?.[2] || []
  ).map(([code, abbr]) => ({
    code,
    label: country === "NG" && abbr === "FC" ? "FCT (Abuja)" : code,
    aliases: abbr || "",
  }));
  function choose(code: string) {
    if (code === country) return;
    if (
      country &&
      [
        "street",
        "region",
        "postal",
        "city",
        "latitude",
        "longitude",
        "radius",
        "phone",
        "zone",
        "currency",
      ].some((k) => v[k]) &&
      !confirm(
        "Change country? Address, coordinates and radius will be cleared. Local defaults will be refreshed. An entered phone number keeps its calling code.",
      )
    )
      return;
    set({
      ...v,
      ...suggested(code),
      ...(country
        ? {
            street: "",
            region: "",
            postal: "",
            city: "",
            ...(settings ? { latitude: "", longitude: "", radius: "" } : {}),
          }
        : {}),
    });
  }
  const hidden = (section: string) => !!tab && section !== tab;
  const text = (key: string, label: string, needed = false) => (
    <label>
      {label}
      {needed ? " *" : " (optional)"}
      <input
        name={key}
        required={needed}
        maxLength={150}
        value={v[key] || ""}
        onChange={(e) => update(key)(e.target.value)}
        pattern={key === "postal" && !settings ? postcodes[country] : undefined}
        title={
          key === "postal"
            ? "Enter a valid postal code for the selected country"
            : undefined
        }
      />
    </label>
  );
  return (
    <>
      <div className="wide" hidden={hidden("Business address")}>
        <SearchSelect
          name="country"
          label="Country"
          options={countries}
          value={country}
          select={choose}
        />
      </div>
      <div className="wide" hidden={hidden("Profile")}>
        <Phone
          initial={v.phone}
          label="Business phone"
          country={country}
          change={update("phone")}
        />
      </div>
      {website && <div className="wide">{website}</div>}
      <div className="wide" hidden={hidden("Business address")}>
        {text(
          "street",
          mode === "agency" ? "Office address" : "Physical childcare address",
          required,
        )}
        {required && (
          <p>Use your centre’s street address for local advertising.</p>
        )}
      </div>
      <div hidden={hidden("Business address")}>
        <SearchSelect
          manual
          name="region"
          label={regionLabels[country] || "Region or province"}
          disabled={!country}
          optional={!(required && ["US", "AU", "CA"].includes(country))}
          value={v.region}
          options={regions}
          select={update("region")}
        />
      </div>
      <div hidden={hidden("Business address")}>
        {text("city", "City", required || settings || mode === "client")}
      </div>
      <div hidden={hidden("Business address")}>
        {text(
          "postal",
          country === "US"
            ? "ZIP code"
            : country === "GB"
              ? "Postcode"
              : "Postal code",
          required && ["US", "AU", "CA", "GB"].includes(country),
        )}
      </div>
      <div hidden={hidden("Profile")}>
        <SearchSelect
          name="zone"
          label="Time zone"
          options={zoneOptions(country)}
          value={v.zone}
          select={update("zone")}
        />
      </div>
      <div hidden={hidden("Profile")}>
        <SearchSelect
          name="currency"
          label="Currency"
          options={currencies}
          value={v.currency}
          select={update("currency")}
        />
      </div>
      <label hidden={hidden("Marketing radius")}>
        Distance units *
        <select
          name="units"
          required
          value={v.units || (settings ? "mi" : "")}
          onChange={(e) => update("units")(e.target.value)}
        >
          <option value="">Choose units</option>
          <option value="mi">Miles</option>
          <option value="km">Kilometres</option>
        </select>
      </label>
    </>
  );
}
