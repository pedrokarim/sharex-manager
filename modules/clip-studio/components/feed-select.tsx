"use client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
export function FeedSelect({
  label,
  value,
  options,
  change,
}: {
  label: string;
  value: string;
  options: Record<string, string>;
  change: (value: string) => void;
}) {
  return (
    <div className="grid min-w-0 gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <Select value={value} onValueChange={change}>
        <SelectTrigger aria-label={label} title={options[value]} className="w-full min-w-0 bg-background">
          <SelectValue className="min-w-0">
            <span className="min-w-0 truncate" title={options[value]}>
              {options[value]}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent className="max-w-[min(90vw,28rem)]">
          {Object.entries(options).map(([key, text]) => (
            <SelectItem key={key} value={key} className="[overflow-wrap:anywhere]">
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
