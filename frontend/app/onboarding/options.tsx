import { useState, useId, useRef, useSyncExternalStore } from "react";
const subscribe = () => () => {};

// Mirror the accepted ISO sets in backend/app/locations.py. Display labels are localised by ICU.
const COUNTRIES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  );
const CURRENCIES =
  "AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF XSU YER ZAR ZMW ZWG ZWL".split(
    " ",
  );
export type Option = {
  code: string;
  label: string;
  short?: string;
  aliases?: string;
};
const regions = new Intl.DisplayNames("en", { type: "region" }),
  money = new Intl.DisplayNames("en", { type: "currency" });
function sorted(options: Option[]) {
  return options.sort((a, b) => a.label.localeCompare(b.label, "en"));
}
export const countries = sorted(
  COUNTRIES.map((code) => ({ code, label: regions.of(code) || code })),
);
export const currencies = sorted(
  CURRENCIES.map((code) => ({
    code,
    label: (money.of(code) || code) + " (" + code + ")",
  })),
);
export function zoneName(code: string) {
  if (code === "Africa/Lagos") return "West Africa Time — Lagos";
  if (code === "UTC") return "Coordinated Universal Time";
  const parts = code.replaceAll("_", " ").split("/");
  const city = parts.pop();
  return city + " · " + parts.join(", ");
}
export const zones = sorted(
  [
    ...new Set([
      ...Intl.supportedValuesOf("timeZone"),
      "UTC",
      "Europe/Kyiv",
      "Asia/Kolkata",
      "America/New_York",
      "Australia/Sydney",
    ]),
  ].map((code) => ({ code, label: zoneName(code) })),
);
export const friendly = (key: string, value: string) =>
  ({ country: regions, currency: money })[key]?.of(value) ??
  (key === "zone"
    ? zoneName(value)
    : key === "role"
      ? value === "agency"
        ? "Marketing agency"
        : "Childcare business"
      : key === "units"
        ? value === "mi"
          ? "Miles"
          : "Kilometres"
        : value);
export function SearchSelect({
  label,
  value,
  options,
  select,
  optional = false,
  manual = false,
  disabled = false,
  name,
}: {
  label: string;
  optional?: boolean;
  manual?: boolean;
  disabled?: boolean;
  name?: string;
  value?: string;
  options: Option[];
  select: (value: string) => void;
}) {
  const id = useId(),
    ref = useRef<HTMLInputElement>(null);
  // Ignore early input until React can filter and commit the same option.
  const interactive = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [query, search] = useState<string | null>(null),
    [index, highlight] = useState(0);
  const current = options.find((o) => o.code === value);
  const results = options.filter(
    (o) =>
      !query ||
      [o.label, o.code, o.aliases || ""].some((t) =>
        t.toLowerCase().includes(query.toLowerCase().trim()),
      ),
  );
  if (
    manual &&
    query?.trim() &&
    !results.some((o) => o.label.toLowerCase() === query.trim().toLowerCase())
  )
    results.push({ code: query.trim(), label: "Use “" + query.trim() + "”" });
  function pick(option: Option) {
    select(option.code);
    search(null);
    ref.current?.blur();
  }
  const open = query !== null;
  return (
    <div className="cs-combo" data-field={name}>
      {name && <input type="hidden" name={name} value={value || ""} />}
      <label htmlFor={id}>
        {label}
        {optional ? " (optional)" : " *"}
      </label>
      <input
        ref={ref}
        id={id}
        type="text"
        autoComplete="off"
        role="combobox"
        aria-controls={id + "-list"}
        aria-expanded={open}
        aria-autocomplete="list"
        aria-activedescendant={
          open && results[index] ? id + "-" + index : undefined
        }
        required={!optional}
        disabled={disabled || !interactive}
        maxLength={150}
        placeholder={"Search " + label.toLowerCase()}
        value={query ?? current?.short ?? current?.label ?? value ?? ""}
        onFocus={() => {
          highlight(0);
          search("");
        }}
        onChange={(e) => {
          highlight(0);
          search(e.target.value);
        }}
        onBlur={() => search(null)}
        onKeyDown={(e) => {
          if (optional && e.key === "Backspace" && query === "") {
            select("");
            return;
          }
          if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            search(null);
            ref.current?.blur();
          }
          if (e.key === "Enter" && open) {
            e.preventDefault();
            if (results[index]) pick(results[index]);
            return;
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const n = Math.max(
              0,
              Math.min(
                index + (e.key === "ArrowDown" ? 1 : -1),
                results.length - 1,
              ),
            );
            highlight(n);
            document
              .getElementById(id + "-" + n)
              ?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      <div
        hidden={!open}
        className="cs-options"
        id={id + "-list"}
        role="listbox"
        aria-label={label}
      >
        {open && optional && value && (
          <div
            role="option"
            aria-selected={false}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick({ code: "", label: "" })}
          >
            Clear selection
          </div>
        )}
        {open &&
          results.map((o, i) => (
            <div
              role="option"
              id={id + "-" + i}
              key={o.code}
              aria-selected={value === o.code}
              data-active={i === index}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
            >
              {o.label}
            </div>
          ))}
        {!results.length && (
          <div role="status">No matches. Try another name.</div>
        )}
      </div>
    </div>
  );
}
