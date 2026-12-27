/** Explain diagram for designs in motion: who calls whom, in which order, and how it ends. */
import type { SeqStep } from "../sequence.ts";
import { StoryPlayer, type Story } from "../story.ts";
import type { EngineOptions } from "../types.ts";

export type StoryId = "flags" | "checked" | "mail-down" | "listeners" | "night-test" | "fixed-clock" | "gates" | "gates-cas";

type Lane = "shop" | "order" | "store" | "customer" | "service" | "stock" | "mailer" | "loyalty" | "build" | "desk" | "time" | "bank" | "north" | "south" | "spot7" | "spot8";
const LABELS: Readonly<Record<Lane, string>> = {
  shop: "Shop",
  order: "Order",
  store: "Warehouse",
  customer: "Customer",
  service: "OrderService",
  stock: "Stock",
  mailer: "Mailer",
  loyalty: "Loyalty",
  build: "Test",
  desk: "CancelDesk",
  time: "Clock",
  bank: "Bank",
  north: "North gate",
  south: "South gate",
  spot7: "Spot 7",
  spot8: "Spot 8",
};
const s = (from: Lane, to: Lane, label: string, kind: SeqStep["kind"] = "call"): SeqStep => ({ from, to, label, kind });

const STORIES: Record<StoryId, Story<Lane>> = {
  flags: {
    title: "An order with three booleans: paid, shipped, cancelled",
    lanes: ["customer", "order", "store"],
    steps: [
      s("customer", "order", "pay()"),
      s("order", "order", "paid = true", "note"),
      s("store", "order", "ship()"),
      s("order", "order", "paid, shipped = true", "note"),
      s("customer", "order", "cancel()"),
      s("order", "order", "paid, shipped, cancelled = true", "fail"),
      s("order", "customer", "money back", "fail"),
      s("store", "customer", "and the parcel", "event"),
    ],
    end: { ok: false, label: "All three true", place: "order", db: "shipped and cancelled", text: "Three booleans have eight combinations, and some of them can’t exist in real life. Nothing in this class rules them out." },
  },
  checked: {
    title: "The same calls, with one state and a table of allowed steps",
    lanes: ["customer", "order", "store"],
    steps: [
      s("customer", "order", "pay()"),
      s("order", "order", "NEW → PAID", "fix"),
      s("store", "order", "ship()"),
      s("order", "order", "PAID → SHIPPED", "fix"),
      s("customer", "order", "cancel()"),
      s("order", "order", "SHIPPED → CANCELLED? not allowed", "fix"),
      s("order", "customer", "too late, please send it back", "reply"),
    ],
    end: { ok: true, label: "Refused", place: "order", db: "SHIPPED", text: "One field can’t hold two states. And the table says no before anything happens, in one place for all callers." },
  },
  "mail-down": {
    title: "place() calls everybody itself",
    lanes: ["shop", "service", "mailer", "loyalty"],
    steps: [
      s("shop", "service", "place(order)"),
      s("service", "service", "stock.reserve()", "note"),
      s("service", "mailer", "sendReceipt()"),
      s("mailer", "service", "no mail server: exception", "fail"),
      s("service", "shop", "order failed", "fail"),
      s("service", "loyalty", "never called", "note"),
    ],
    end: { ok: false, label: "No mail, no order", place: "stock", db: "still reserved", text: "The mail was nice to have, and it stopped the sale. The stock is reserved for an order that doesn’t exist." },
  },
  listeners: {
    title: "place() tells a list of listeners, and catches each one’s error",
    lanes: ["shop", "service", "mailer", "loyalty"],
    steps: [
      s("shop", "service", "place(order)"),
      s("service", "service", "stock.reserve(): must work", "fix"),
      s("service", "mailer", "placed(order)"),
      s("mailer", "service", "no mail server: exception", "fail"),
      s("service", "service", "log it, go on", "fix"),
      s("service", "loyalty", "placed(order)", "fix"),
      s("service", "shop", "thank you", "reply"),
    ],
    end: { ok: true, label: "Order taken", place: "log", db: "1 receipt not sent", text: "What must succeed is a direct call. Everybody else is told, and can’t stop the order. A new listener changes nothing here." },
  },
  "night-test": {
    title: "The rule: free until 24 hours before. The class asks Instant.now() itself",
    lanes: ["build", "desk", "bank"],
    steps: [
      s("build", "desk", "Sunday 11:00: cancel(booking)"),
      s("desk", "desk", "now(): 33 hours before", "note"),
      s("desk", "bank", "refund(500), for real", "fail"),
      s("desk", "build", "true: green", "reply"),
      s("build", "desk", "Sunday 22:00: cancel(booking)"),
      s("desk", "desk", "now(): 22 hours before", "note"),
      s("desk", "build", "false: red", "fail"),
    ],
    end: { ok: false, label: "Red after 20:00", place: "code changes in between", db: "none", text: "Nobody touched the code. The test depends on the hour, and every green run sends real money." },
  },
  "fixed-clock": {
    title: "Clock and Bank come in through the constructor",
    lanes: ["build", "desk", "time", "bank"],
    steps: [
      s("build", "time", "fixed: 26 hours before", "fix"),
      s("build", "bank", "a stand-in that only notes", "fix"),
      s("build", "desk", "cancel(booking)"),
      s("desk", "time", "what time is it?"),
      s("time", "desk", "26 hours before", "reply"),
      s("desk", "bank", "refund(500)"),
      s("desk", "build", "true: green, at any hour", "fix"),
    ],
    end: { ok: true, label: "Always green", place: "real refunds", db: "0", text: "In production Main (or Spring) passes the system clock and the real bank. The class can’t tell the difference." },
  },
  gates: {
    title: "if (spot.car == null) spot.car = car, at two gates",
    lanes: ["north", "south", "spot7"],
    steps: [
      s("north", "spot7", "free?"),
      s("spot7", "north", "yes", "reply"),
      s("south", "spot7", "free?"),
      s("spot7", "south", "yes", "fail"),
      s("north", "spot7", "car = DL 4401"),
      s("south", "spot7", "car = MH 1207", "fail"),
    ],
    end: { ok: false, label: "Two cars, one spot", place: "spot 7", db: "MH 1207", text: "Between looking and taking, the other gate looked, too. With one gate you’d never see it." },
  },
  "gates-cas": {
    title: "spot.tryTake(car): look and take in one step",
    lanes: ["north", "south", "spot7", "spot8"],
    steps: [
      s("north", "spot7", "take it if it’s free", "fix"),
      s("spot7", "north", "true", "reply"),
      s("south", "spot7", "take it if it’s free"),
      s("spot7", "south", "false", "reply"),
      s("south", "spot8", "take it if it’s free", "fix"),
      s("spot8", "south", "true", "reply"),
    ],
    end: { ok: true, label: "One car each", place: "spots 7 and 8", db: "DL 4401, MH 1207", text: "compareAndSet decides who was first. The other one gets a clear no, and tries the next spot." },
  },
};

export const STORY_IDS = Object.keys(STORIES) as StoryId[];

export class DesignStoryScene extends StoryPlayer<StoryId, Lane> {
  constructor(options?: EngineOptions) {
    super(STORIES, LABELS, "flags", options);
  }
}
