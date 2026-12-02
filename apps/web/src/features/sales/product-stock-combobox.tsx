import type { Product } from "@cuadre/contracts";
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";
import { salesOrdersMessages, unitOfMeasureLabels } from "@/messages";

export function ProductStockCombobox({
  products,
  onHandByProductId,
  value,
  onSelect,
  ariaLabel,
  invalid,
}: {
  products: readonly Product[];
  onHandByProductId: ReadonlyMap<string, string>;
  value: string;
  onSelect: (product: Product) => void;
  ariaLabel: string;
  invalid?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const selected = products.find((p) => p.id === value);
  const m = salesOrdersMessages.form;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          aria-invalid={invalid}
          className={cn(
            "w-full max-w-[340px] justify-between px-3 font-normal",
            selected === undefined && "text-muted-foreground",
            invalid && "border-destructive",
          )}
        >
          <span className="truncate">
            {selected === undefined
              ? m.productPlaceholder
              : `${selected.sku} — ${selected.name} (${unitOfMeasureLabels[selected.unitOfMeasure]})`}
          </span>
          <ChevronsUpDownIcon aria-hidden="true" className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[460px] p-0">
        <Command>
          <CommandInput placeholder={m.searchProductPlaceholder} />
          <CommandList>
            <CommandEmpty>{m.noProductsFound}</CommandEmpty>
            <CommandGroup>
              {products.map((product) => {
                const onHand = onHandByProductId.get(product.id) ?? "0";
                const isSelected = product.id === value;
                return (
                  <CommandItem
                    key={product.id}
                    value={`${product.sku} ${product.name}`}
                    onSelect={() => {
                      onSelect(product);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <CheckIcon
                        aria-hidden="true"
                        className={cn("size-4 shrink-0", isSelected ? "opacity-100" : "opacity-0")}
                      />
                      <span className="truncate">
                        {product.sku} — {product.name} ({unitOfMeasureLabels[product.unitOfMeasure]}
                        )
                      </span>
                    </span>
                    <span className="shrink-0 text-caption text-muted-foreground tabular-nums">
                      {m.stockLabel(formatQuantity(onHand))}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
