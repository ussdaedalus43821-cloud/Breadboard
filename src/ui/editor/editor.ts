// Editor interaction state: palette tool, hover, click-to-place, drag-to-wire,
// click-to-toggle switches, right-click remove. Works in board terminals and
// pitch points, not pixels, so it is testable without a DOM; the canvas layer
// converts pointer events.

import { terminalPosition, type BoardTerminal, type Point } from '../../domain/breadboard/spec';
import { pin, terminalKey, type TerminalKey } from '../../domain/breadboard/terminal';
import {
  occupancy,
  occupantId,
  partAtPoint,
  wireAtPoint,
  type Circuit,
  type Supply,
} from '../../domain/circuit/circuit';
import { applyCommand, type Command } from '../../domain/circuit/commands';
import { footprintAt } from '../../domain/parts/footprint';
import { getPartDef } from '../../domain/parts/registry';
import type { Level } from '../../domain/sim/solver';
import type { CircuitHost, SimFrame } from '../../protocol/circuit-host';

/**
 * The supply lead whose tag is under `p` (pitch units). Tags are drawn left of
 * the lead's hole (part-shapes.ts drawSupply): x from -1.85 to 0, y ±0.35.
 */
export function supplyTagAt(c: Circuit, p: Point): Supply | undefined {
  return c.supplies.find((s) => {
    const at = terminalPosition(c.spec, s.at);
    const dx = p.x - at.x;
    return dx >= -1.85 && dx <= 0 && Math.abs(p.y - at.y) <= 0.4;
  });
}

/** Logic-analyzer channels (matches the sim worker's trace). */
export const MAX_PROBES = 4;

export type Tool =
  | { readonly kind: 'select' }
  | { readonly kind: 'part'; readonly type: string }
  | { readonly kind: 'wire' }
  | { readonly kind: 'supply'; readonly supply: 'power' | 'ground' | 'clock' };

/** What the renderer should draw on top of the circuit. */
export type Preview =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'part';
      readonly type: string;
      readonly pins: Readonly<Record<string, BoardTerminal>> | null;
      readonly valid: boolean;
    }
  | {
      readonly kind: 'wire';
      readonly from: BoardTerminal;
      readonly to: BoardTerminal | null;
      readonly valid: boolean;
    };

export class Editor {
  tool: Tool = { kind: 'select' };
  hover: BoardTerminal | null = null;
  /** Part or supply lead shown in the inspector (Select tool). */
  selected: string | null = null;
  /** Wires on the logic analyzer, in channel order (at most MAX_PROBES). */
  probes: string[] = [];
  /** Status line text: last result or a hint. */
  message = 'Pick a part from the palette, then click a hole.';
  private dragFrom: BoardTerminal | null = null;
  private circuit: Circuit | null = null;
  private latest: SimFrame | null = null;
  private levels = new Map<TerminalKey, { net: string; level: Level; volts: number | null }>();

  constructor(
    private readonly host: CircuitHost,
    private readonly onChange: () => void = () => {},
  ) {
    host.subscribe((c) => {
      this.circuit = c;
      // An undo or a load can take the selected part, or a probed wire, away.
      if (this.selected && ![...c.parts, ...c.supplies].some((p) => p.id === this.selected)) {
        this.selected = null;
      }
      const alive = this.probes.filter((id) => c.wires.some((w) => w.id === id));
      if (alive.length !== this.probes.length) {
        this.probes = alive;
        void this.sendProbes();
      }
      this.onChange();
    });
    host.subscribeFrames((f) => {
      this.latest = f;
      this.levels = new Map();
      for (const net of f.nets) {
        for (const key of net.terminals) {
          this.levels.set(key, { net: net.id, level: net.level, volts: net.volts });
        }
      }
      this.onChange();
    });
  }

  get current(): Circuit {
    if (!this.circuit) throw new Error('Editor used before the circuit host was ready');
    return this.circuit;
  }

  get frame(): SimFrame | null {
    return this.latest;
  }

  /** Level of the net a terminal is on, per the latest frame. */
  levelOf(key: TerminalKey): Level | undefined {
    return this.levels.get(key)?.level;
  }

  /** One line about the hovered hole: its key, what is in it, its net and level. */
  hoverInfo(): string {
    if (!this.hover || !this.circuit) return '';
    const key = terminalKey(this.hover);
    const who = occupancy(this.circuit).get(key);
    const what = !who
      ? ''
      : who.kind === 'pin'
        ? ` · ${terminalKey(pin(who.part, who.pin))}`
        : ` · ${occupantId(who)}`;
    const lv = this.levels.get(key);
    if (!lv) return `${key}${what}`;
    const volts = lv.volts === null ? '' : ` · ${lv.volts.toFixed(2)} V`;
    const partId = who?.kind === 'pin' ? who.part : undefined;
    const part = partId === undefined ? undefined : this.latest?.parts[partId];
    const current =
      part?.burnt === true
        ? ` · ${partId} burnt out`
        : part?.milliamps !== undefined
          ? ` · ${partId} ${Math.abs(part.milliamps).toFixed(1)} mA`
          : '';
    const level =
      lv.level === 'Z' ? 'floating (Z)' : lv.level === 'X' ? 'in-between (X)' : `level ${lv.level}`;
    return `${key}${what} · ${lv.net} · ${level}${volts}${current}`;
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.dragFrom = null;
    this.message =
      tool.kind === 'part'
        ? tool.type === 'led-red'
          ? 'LED (red): click a hole for the anode (+). The cathode (−) goes in the next hole. Always add a series resistor.'
          : `${getPartDef(tool.type).label}: click a hole to place it.`
        : tool.kind === 'wire'
          ? 'Wire: drag from one hole to another (clicking two holes does not draw a wire).'
          : tool.kind === 'supply'
            ? tool.supply === 'clock'
              ? 'Clock lead: click a hole. Select it afterwards to change its frequency.'
              : `${tool.supply === 'power' ? '+5 V' : 'Ground'} lead: click a hole (normally a rail).`
            : 'Select: click a part to inspect it (switches flip), a wire to probe it; Delete or right-click removes.';
    this.onChange();
  }

  /** Show a status message. */
  say(message: string): void {
    this.message = message;
    this.onChange();
  }

  pointerMove(t: BoardTerminal | null): void {
    this.hover = t;
    this.onChange();
  }

  /** `point` is the pointer in pitch coordinates, for clicks on part bodies. */
  async pointerDown(t: BoardTerminal | null, point?: Point): Promise<void> {
    const tool = this.tool;
    if (tool.kind === 'select') {
      await this.selectAt(t, point);
      return;
    }
    if (!t) return;
    if (tool.kind === 'part') {
      await this.run({ op: 'place', type: tool.type, at: terminalKey(t) }, 'Placed');
    } else if (tool.kind === 'supply') {
      await this.run({ op: tool.supply, at: terminalKey(t) }, 'Connected');
    } else {
      this.dragFrom = t;
      this.onChange();
    }
  }

  async pointerUp(t: BoardTerminal | null): Promise<void> {
    const from = this.dragFrom;
    this.dragFrom = null;
    if (this.tool.kind !== 'wire' || !from) return;
    if (!t || terminalKey(t) === terminalKey(from)) {
      this.onChange();
      return;
    }
    await this.run({ op: 'wire', from: this.wireEnd(from), to: this.wireEnd(t) }, 'Wired');
  }

  /** Right-click: remove whatever part, wire or supply has a lead in `t`. */
  async removeAt(t: BoardTerminal | null): Promise<void> {
    if (!t) return;
    const who = occupancy(this.current).get(terminalKey(t));
    if (!who) return;
    await this.run({ op: 'remove', id: occupantId(who) }, 'Removed');
  }

  preview(): Preview {
    const c = this.circuit;
    if (!c) return { kind: 'none' };
    if (this.tool.kind === 'part' && this.hover) {
      const fp = footprintAt(c.spec, getPartDef(this.tool.type), this.hover);
      const valid = applyCommand(c, {
        op: 'place',
        type: this.tool.type,
        at: terminalKey(this.hover),
      }).ok;
      return { kind: 'part', type: this.tool.type, pins: fp.ok ? fp.pins : null, valid };
    }
    if (this.tool.kind === 'wire' && this.dragFrom) {
      const to = this.hover;
      const valid =
        !!to &&
        applyCommand(c, { op: 'wire', from: this.wireEnd(this.dragFrom), to: this.wireEnd(to) }).ok;
      return { kind: 'wire', from: this.dragFrom, to, valid };
    }
    return { kind: 'none' };
  }

  /** Flip the switch whose pin is in `t`, or whose body is under `point`. */
  /** Change the selected resistor's value (the inspector's control). */
  async setResistance(ohms: number): Promise<void> {
    if (!this.selected) return;
    await this.run({ op: 'setResistance', id: this.selected, ohms }, 'Changed');
  }

  /** Change the selected clock lead's period (the inspector's control). */
  async setPeriod(periodTicks: number): Promise<void> {
    if (!this.selected) return;
    await this.run({ op: 'setPeriod', id: this.selected, periodTicks }, 'Changed');
  }

  /** Add a wire to the logic analyzer, or take it off. */
  async toggleProbe(wireId: string): Promise<void> {
    if (this.probes.includes(wireId)) {
      this.probes = this.probes.filter((id) => id !== wireId);
      this.message = `${wireId} off the analyzer.`;
    } else if (this.probes.length >= MAX_PROBES) {
      this.message = `The analyzer has ${MAX_PROBES} channels: click a probed wire to free one.`;
      this.onChange();
      return;
    } else {
      this.probes = [...this.probes, wireId];
      this.message = `${wireId} on analyzer channel ${this.probes.length}.`;
    }
    await this.sendProbes();
    this.onChange();
  }

  /** The analyzer samples each probed wire at its `from` end (a wire is one net). */
  private async sendProbes(): Promise<void> {
    const keys = this.probes.map((id) => {
      const w = this.circuit?.wires.find((x) => x.id === id);
      return w ? terminalKey(w.from) : '';
    });
    await this.host.setProbes(keys.filter(Boolean));
  }

  /** Delete key: remove the selected part. */
  async removeSelected(): Promise<void> {
    if (!this.selected) return;
    await this.run({ op: 'remove', id: this.selected }, 'Removed');
  }

  /**
   * Select the part whose pin is in `t`, or whose body is under `point`, for
   * the inspector; flip it if it is a switch. Clicking empty board deselects.
   */
  private async selectAt(t: BoardTerminal | null, point?: Point): Promise<void> {
    const c = this.current;
    const who = t ? occupancy(c).get(terminalKey(t)) : undefined;
    const supply =
      who?.kind === 'supply' ? who.supply : !who && point ? supplyTagAt(c, point)?.id : undefined;
    if (supply) {
      this.selected = supply;
      const lead = c.supplies.find((x) => x.id === supply);
      this.message =
        lead?.kind === 'clock'
          ? `Selected ${supply}: pick its frequency in the inspector.`
          : `Selected ${supply}.`;
      this.onChange();
      return;
    }
    const wire =
      who?.kind === 'wire'
        ? c.wires.find((w) => w.id === who.wire)
        : !who && point && !partAtPoint(c, point.x, point.y)
          ? wireAtPoint(c, point.x, point.y)
          : undefined;
    if (wire) {
      await this.toggleProbe(wire.id);
      return;
    }
    const part =
      who?.kind === 'pin'
        ? c.parts.find((p) => p.id === who.part)
        : point
          ? partAtPoint(c, point.x, point.y)
          : undefined;
    this.selected = part?.id ?? null;
    if (!part) {
      this.onChange();
      return;
    }
    if (getPartDef(part.type).kind !== 'switch') {
      this.message = `Selected ${part.id}.`;
      this.onChange();
      return;
    }
    const next = (part.state?.['position'] ?? 0) === 1 ? 0 : 1;
    const r = await this.host.apply({ op: 'set', id: part.id, value: next });
    const label = part.type === 'switch-spst' ? (next ? 'closed' : 'open') : `position ${next}`;
    this.message = r.ok ? `${part.id} ${label}.` : `${r.error.code}: ${r.error.message}`;
    this.onChange();
  }

  /** A hole holding a part pin is wired "to that pin"; the dispatcher picks the free hole. */
  private wireEnd(t: BoardTerminal): TerminalKey {
    const who = occupancy(this.current).get(terminalKey(t));
    return terminalKey(who?.kind === 'pin' ? pin(who.part, who.pin) : t);
  }

  private async run(cmd: Command, verb: string): Promise<void> {
    const r = await this.host.apply(cmd);
    this.message = r.ok ? `${verb} ${r.id}.` : `${r.error.code}: ${r.error.message}`;
    this.onChange();
  }
}
