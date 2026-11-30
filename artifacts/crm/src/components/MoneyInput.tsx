import { forwardRef, useRef, useState, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { formatMoney, parseMoney } from "@/lib/utils";

interface MoneyInputProps {
  value?: number | string;
  onChange?: (value: number) => void;
  onBlur?: () => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  name?: string;
}

const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(
  ({ value, onChange, onBlur, placeholder = "0", disabled, className, name }, ref) => {
    const rawNum = typeof value === "string" ? parseMoney(value) : (value ?? 0);
    const [display, setDisplay] = useState(rawNum > 0 ? formatMoney(rawNum) : "");
    const internalRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
      const num = typeof value === "string" ? parseMoney(value) : (value ?? 0);
      const current = parseMoney(display);
      if (num !== current) {
        setDisplay(num > 0 ? formatMoney(num) : "");
      }
    }, [value]);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const raw = e.target.value;
      const digitsOnly = raw.replace(/\D/g, "");
      if (digitsOnly === "") {
        setDisplay("");
        onChange?.(0);
        return;
      }
      const num = parseInt(digitsOnly, 10);
      const formatted = formatMoney(num);
      setDisplay(formatted);
      onChange?.(num);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "-" || e.key === "e" || e.key === "E" || e.key === "+") {
        e.preventDefault();
      }
    };

    return (
      <Input
        ref={(node) => {
          internalRef.current = node;
          if (typeof ref === "function") ref(node);
          else if (ref) ref.current = node;
        }}
        type="text"
        inputMode="numeric"
        name={name}
        value={display}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={onBlur}
        placeholder={placeholder}
        disabled={disabled}
        className={className}
      />
    );
  },
);

MoneyInput.displayName = "MoneyInput";

export { MoneyInput };
