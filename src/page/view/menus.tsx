import {
  Bell,
  ChevronLeft,
  ClipboardPaste,
  Copy,
  EllipsisVertical,
  Fullscreen,
  House,
  Layers,
  Mic,
  Minus,
  Plus,
  Power,
  PowerOff,
  Redo2,
  RotateCcwSquare,
  RotateCwSquare,
  Scan,
  Smartphone,
  SunMoon,
  TextSelect,
  Undo2,
  Volume2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Menubar, MenubarContent, MenubarMenu, MenubarTrigger } from "@/components/ui/menubar";
import { canHear } from "../sound";
import { type Actions, useStore } from "../store";
import { Tool } from "./tool";

type Props = { actions: Actions };

function EditRows({ actions: { act, shortcut } }: Props) {
  const isOff = !useStore().isConnected;
  return (
    <>
      <DropdownMenuItem disabled={isOff} onClick={() => shortcut("z")}>
        <Undo2 /> Undo
      </DropdownMenuItem>
      <DropdownMenuItem disabled={isOff} onClick={() => shortcut("Z")}>
        <Redo2 /> Redo
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={isOff} onClick={() => act("copy")}>
        <Copy /> Copy
      </DropdownMenuItem>
      <DropdownMenuItem disabled={isOff} onClick={() => act("paste")}>
        <ClipboardPaste /> Paste
      </DropdownMenuItem>
      <DropdownMenuItem disabled={isOff} onClick={() => shortcut("a")}>
        <TextSelect /> Select all
      </DropdownMenuItem>
    </>
  );
}

function DeviceRows({ actions: { act, press, rotate, listen, speak } }: Props) {
  const { isConnected, chosen, hears, canSpeak, speaks } = useStore();
  const isOff = !isConnected;
  return (
    <>
      <DropdownMenuItem disabled={isOff} onClick={() => press("back")}>
        <ChevronLeft /> Back
      </DropdownMenuItem>
      <DropdownMenuItem disabled={isOff} onClick={() => press("home")}>
        <House /> Home
      </DropdownMenuItem>
      <DropdownMenuItem disabled={isOff} onClick={() => press("recents")}>
        <Layers /> Recent apps
      </DropdownMenuItem>
      <DropdownMenuItem disabled={isOff} onClick={() => act("notifications")}>
        <Bell /> Notifications
      </DropdownMenuItem>
      <DropdownMenuItem disabled={isOff} onClick={() => press("power")}>
        <Power /> Lock or wake
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={isOff} onClick={() => rotate(-1)}>
        <RotateCcwSquare /> Rotate left
      </DropdownMenuItem>
      <DropdownMenuItem disabled={isOff} onClick={() => rotate(1)}>
        <RotateCwSquare /> Rotate right
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={isOff} onClick={() => act("appearance")}>
        <SunMoon /> Light or dark
      </DropdownMenuItem>
      {canHear() && (
        <DropdownMenuCheckboxItem disabled={isOff} checked={hears} onCheckedChange={listen} closeOnClick>
          <Volume2 /> Sound
        </DropdownMenuCheckboxItem>
      )}
      {canSpeak && (
        <DropdownMenuCheckboxItem disabled={isOff} checked={speaks} onCheckedChange={speak} closeOnClick>
          <Mic /> Speak into its microphone
        </DropdownMenuCheckboxItem>
      )}
      <DropdownMenuSeparator />
      {chosen?.isReal ? (
        // Its own button turns it on too, which nobody hears of here: so there is a row for each, and no mark.
        <>
          <DropdownMenuItem disabled={isOff} onClick={() => act("screen-off")}>
            <PowerOff /> Turn its own screen off
          </DropdownMenuItem>
          <DropdownMenuItem disabled={isOff} onClick={() => act("screen-on")}>
            <Smartphone /> Turn its own screen on
          </DropdownMenuItem>
        </>
      ) : (
        <DropdownMenuItem variant="destructive" disabled={isOff} onClick={() => act("shut-down")}>
          <PowerOff /> Shut down
        </DropdownMenuItem>
      )}
    </>
  );
}

function SizeRows({ actions: { zoom, frame } }: Props) {
  const { isConnected, zoom: size, framed } = useStore();
  const isOff = !isConnected;
  return (
    <>
      <DropdownMenuCheckboxItem
        disabled={isOff}
        checked={size === "fit"}
        onCheckedChange={() => zoom("fit")}
        closeOnClick
      >
        <Fullscreen /> Fit
      </DropdownMenuCheckboxItem>
      <DropdownMenuCheckboxItem disabled={isOff} checked={size === 1} onCheckedChange={() => zoom(1)} closeOnClick>
        <Scan /> Actual size
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem disabled={isOff} checked={framed} onCheckedChange={frame} closeOnClick>
        <Smartphone /> Device frame
      </DropdownMenuCheckboxItem>
    </>
  );
}

const TRIGGER = "h-full rounded-md px-2.5 pointer-coarse:px-3";

/**
 * A press beside an open menu does what it does without one, so that nothing on the device has to be pressed twice.
 * On a wide page a menu for each, on a narrow one all of it behind one button.
 */
export function Menus({ actions }: Props) {
  const { zoom } = actions;
  const { isConnected, isSeen, scale } = useStore();
  return (
    <>
      <Menubar modal={false} className="border-0 p-0 max-sm:hidden pointer-coarse:h-9">
        <MenubarMenu>
          <MenubarTrigger className={TRIGGER}>Edit</MenubarTrigger>
          <MenubarContent sideOffset={10} className="w-48">
            <EditRows actions={actions} />
          </MenubarContent>
        </MenubarMenu>
        <MenubarMenu>
          <MenubarTrigger className={TRIGGER}>Device</MenubarTrigger>
          <MenubarContent sideOffset={10} className="w-60">
            <DeviceRows actions={actions} />
          </MenubarContent>
        </MenubarMenu>
      </Menubar>
      <ButtonGroup aria-label="Zoom" className="max-sm:hidden">
        <Tool
          label="Zoom out"
          side="bottom"
          variant="outline"
          disabled={!isConnected}
          className="pointer-coarse:size-9"
          onClick={() => zoom("out")}
        >
          <Minus />
        </Tool>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" aria-label="Size" className="w-14 px-0 tabular-nums pointer-coarse:h-9" />
            }
          >
            {isSeen ? `${Math.round(scale * 100)}%` : "Fit"}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <SizeRows actions={actions} />
          </DropdownMenuContent>
        </DropdownMenu>
        <Tool
          label="Zoom in"
          side="bottom"
          variant="outline"
          disabled={!isConnected}
          className="pointer-coarse:size-9"
          onClick={() => zoom("in")}
        >
          <Plus />
        </Tool>
      </ButtonGroup>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" aria-label="More" className="sm:hidden pointer-coarse:size-10" />}
        >
          <EllipsisVertical />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Device</DropdownMenuLabel>
            <DeviceRows actions={actions} />
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>View</DropdownMenuLabel>
            <DropdownMenuItem disabled={!isConnected} closeOnClick={false} onClick={() => zoom("in")}>
              <Plus /> Zoom in
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!isConnected} closeOnClick={false} onClick={() => zoom("out")}>
              <Minus /> Zoom out
            </DropdownMenuItem>
            <SizeRows actions={actions} />
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Edit</DropdownMenuLabel>
            <EditRows actions={actions} />
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
