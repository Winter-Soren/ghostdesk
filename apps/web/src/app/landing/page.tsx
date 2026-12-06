import type { Metadata } from "next";

import { LandingPage } from "@/features/landing";

export const metadata: Metadata = {
  title: "ghost-desk · Give agents capital, never your keys",
  description:
    "An autonomous firm: a CEO agent hires, pays, scores, lends to and fires worker agents, on post-quantum vaults, an entropy radar and a Uniswap v4 rebate hook.",
};

export default function Page() {
  return <LandingPage />;
}
