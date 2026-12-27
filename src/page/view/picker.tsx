import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { ChevronsUpDown, Search, Smartphone, Tablet } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
} from "@/components/ui/combobox";
import { InputGroupAddon } from "@/components/ui/input-group";
import type { Device } from "../../messages";
import { type Actions, set, useStore } from "../store";
import { isTouched } from "./touched";

type Group = { value: string; items: Device[] };

const isTablet = ({ name }: Device) => /\btab/i.test(name);

function groupsOf(devices: Device[]): Group[] {
  const emulators = devices.filter(({ isReal }) => !isReal);
  return [
    { value: "Connected", items: devices.filter(({ isReal }) => isReal) },
    { value: "Running", items: emulators.filter(({ running }) => running) },
    { value: "Emulators", items: emulators.filter(({ running }) => !running) },
  ].filter(({ items }) => items.length > 0);
}

/** Which device is shown, with those there are behind it. */
export function Picker({ actions: { choose, refresh } }: { actions: Actions }) {
  const { devices, chosen, isChoosing, isSeen } = useStore();
  const Kind = chosen && isTablet(chosen) ? Tablet : Smartphone;
  return (
    <Combobox
      items={groupsOf(devices)}
      value={chosen ?? null}
      // A letter on the closed button chooses too, and one that was meant for the device would start another.
      onValueChange={(next: Device | null, { reason }) => next && reason === "item-press" && choose(next)}
      isItemEqualToValue={(one: Device, other: Device) => one.id === other.id}
      itemToStringLabel={({ name, system }: Device) => `${name} ${system}`}
      open={isChoosing}
      onOpenChange={(open) => {
        set({ isChoosing: open });
        if (open) refresh();
      }}
      autoHighlight
    >
      <ComboboxPrimitive.Trigger
        aria-label="Device"
        disabled={devices.length === 0}
        render={<Button variant="ghost" className="min-w-0 shrink justify-start px-2 pointer-coarse:h-10" />}
      >
        <span className="relative">
          <Kind />
          {isSeen && (
            <span className="absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full bg-emerald-500 ring-2 ring-background" />
          )}
        </span>
        <span className="truncate">{chosen?.name ?? "Choose a device"}</span>
        {chosen && <span className="shrink-[100] truncate font-normal text-muted-foreground">{chosen.system}</span>}
        <ChevronsUpDown className="text-muted-foreground" />
      </ComboboxPrimitive.Trigger>
      <ComboboxContent initialFocus={isTouched ? false : undefined} className="w-72">
        <ComboboxInput showTrigger={false} placeholder="Search devices" className="ring-0! pointer-coarse:h-10!">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
        </ComboboxInput>
        <ComboboxEmpty>No device has this name</ComboboxEmpty>
        <ComboboxList>
          {({ value, items }: Group) => (
            <ComboboxGroup key={value} items={items}>
              <ComboboxLabel>{value}</ComboboxLabel>
              <ComboboxCollection>
                {(one: Device) => (
                  <ComboboxItem key={one.id} value={one}>
                    {isTablet(one) ? <Tablet /> : <Smartphone />}
                    <span className="truncate">{one.name}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{one.system}</span>
                  </ComboboxItem>
                )}
              </ComboboxCollection>
            </ComboboxGroup>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
