//! Closed-form `afterSwap` backrun (decision 007): the arbitrage that moves a pool's price
//! to the external price, its profit, and the LP rebate α(S) of that profit.
//!
//! The spec writes it on reserves `x`, `y`: Δx* = x − √(xy/P), Δy* = √(xyP) − y,
//! Π* = (√(xP) − √y)² − G. Inside one v4 tick range the pool's virtual reserves are
//! `x = L/√p`, `y = L·√p`, which turns those into products of `L` and a √-price difference
//! `d = |√P − √p|`:
//!
//! ```text
//! Δy* = L·d            Δx* = L·d / (√p·√P)            Π_gross = L·d² / √p
//! ```
//!
//! Every value is an integer: `L` is v4 liquidity, √-prices are wad (√(token1/token0)·1e18),
//! amounts are token base units. Each product goes through a 256-bit `mul_div` and
//! truncates, so Solidity reproduces it with `Math.mulDiv`.

use crate::density::{BPS_DENOMINATOR, WAD_U, hook_fees};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BackrunError {
    /// A √-price of zero has no meaning (an empty side of the pool).
    ZeroPrice,
    /// A result does not fit in u128: the inputs are outside any real pool.
    Overflow,
}

/// The backrun that closes the gap between pool and external price.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BackrunPlan {
    /// v4 swap direction: true sells token0 into the pool (pool price above external).
    pub zero_for_one: bool,
    /// |Δx*|: token0 moved, base units.
    pub amount0: u128,
    /// |Δy*|: token1 moved, base units.
    pub amount1: u128,
    /// Π before gas, token1 base units.
    pub gross_profit: u128,
    /// Π* = gross − gas, floored at 0 (no trade worth doing).
    pub net_profit: u128,
    /// α(S)·Π*, donated to the pool's LPs.
    pub lp_rebate: u128,
    /// Π* − LP rebate, credited to the agent.
    pub agent_profit: u128,
}

/// Sizes the backrun from v4 pool state and the attested entropy.
pub fn backrun_plan(
    liquidity: u128,
    sqrt_price_wad: u128,
    sqrt_price_ext_wad: u128,
    gas_cost: u128,
    entropy_wad: u128,
) -> Result<BackrunPlan, BackrunError> {
    if sqrt_price_wad == 0 || sqrt_price_ext_wad == 0 {
        return Err(BackrunError::ZeroPrice);
    }
    let d = sqrt_price_wad.abs_diff(sqrt_price_ext_wad);
    let amount1 = mul_div(liquidity, d, WAD_U)?;
    let amount0 = mul_div(
        mul_div(liquidity, d, sqrt_price_ext_wad)?,
        WAD_U,
        sqrt_price_wad,
    )?;
    let gross_profit = mul_div(amount1, d, sqrt_price_wad)?;
    let net_profit = gross_profit.saturating_sub(gas_cost);
    let lp_rebate = mul_div(
        net_profit,
        u128::from(hook_fees(entropy_wad).rebate_bps),
        u128::from(BPS_DENOMINATOR),
    )?;
    Ok(BackrunPlan {
        zero_for_one: sqrt_price_wad > sqrt_price_ext_wad,
        amount0,
        amount1,
        gross_profit,
        net_profit,
        lp_rebate,
        agent_profit: net_profit - lp_rebate,
    })
}

/// ⌊a·b / d⌋ with a 256-bit intermediate, like OpenZeppelin `Math.mulDiv`.
fn mul_div(a: u128, b: u128, d: u128) -> Result<u128, BackrunError> {
    const LO: u128 = u64::MAX as u128;
    // Unreachable from `backrun_plan` (every divisor is a checked price or a constant); kept so
    // a zero divisor can never panic.
    if d == 0 {
        return Err(BackrunError::Overflow);
    }
    let (a1, a0, b1, b0) = (a >> 64, a & LO, b >> 64, b & LO);
    let (p00, p01, p10, p11) = (a0 * b0, a0 * b1, a1 * b0, a1 * b1);
    let mid = (p00 >> 64) + (p01 & LO) + (p10 & LO);
    let lo = (p00 & LO) | (mid << 64);
    let hi = p11 + (p01 >> 64) + (p10 >> 64) + (mid >> 64);
    if hi >= d {
        return Err(BackrunError::Overflow);
    }
    // Shift-subtract long division of hi:lo by d; the remainder stays below d.
    let (mut r, mut q) = (hi, 0u128);
    for i in (0..128).rev() {
        let carry = r >> 127;
        r = (r << 1) | ((lo >> i) & 1);
        q <<= 1;
        if carry == 1 || r >= d {
            r = r.wrapping_sub(d);
            q |= 1;
        }
    }
    Ok(q)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::density::LN_4_WAD;

    /// The spec's reserve form, in f64: the slow reference the integer path must agree with.
    fn float_reference(l: f64, sp: f64, se: f64, gas: f64) -> (f64, f64, f64) {
        let (x, y, p_ext) = (l / sp, l * sp, se * se);
        let dx = x - (x * y / p_ext).sqrt();
        let dy = (x * y * p_ext).sqrt() - y;
        let gross = ((x * p_ext).sqrt() - y.sqrt()).powi(2);
        (dx.abs(), dy.abs(), (gross - gas).max(0.0))
    }

    #[test]
    fn mul_div_matches_exact_256_bit_arithmetic() {
        assert_eq!(mul_div(u128::MAX, u128::MAX, u128::MAX), Ok(u128::MAX));
        assert_eq!(mul_div(1 << 127, 4, 8), Ok(1 << 126));
        assert_eq!(mul_div(7, 3, 2), Ok(10));
        assert_eq!(mul_div(u128::MAX, 2, 3), Ok(u128::MAX / 3 * 2));
        assert_eq!(mul_div(u128::MAX, 2, 1), Err(BackrunError::Overflow));
        assert_eq!(mul_div(1, 1, 0), Err(BackrunError::Overflow));
        for (a, b) in [(3u128, 5u128), (u128::MAX, 1), (1 << 100, 1 << 27)] {
            assert_eq!(mul_div(a, b, b), Ok(a));
        }
    }

    #[test]
    fn integer_plan_agrees_with_the_spec_reserve_formula() {
        let wad = WAD_U as f64;
        // ETH/USDC-like book: √p = √2000 in token units, pool 1% and 5% off the external price.
        let l = 3e21;
        for (sp, se) in [(44.72, 44.94), (44.72, 42.6), (1.0, 1.01)] {
            let gas = 1e15;
            let p = backrun_plan(
                l as u128,
                (sp * wad) as u128,
                (se * wad) as u128,
                gas as u128,
                LN_4_WAD,
            )
            .unwrap();
            let (dx, dy, net) = float_reference(l, sp, se, gas);
            for (got, want) in [(p.amount0, dx), (p.amount1, dy), (p.net_profit, net)] {
                assert!(
                    ((got as f64) - want).abs() <= want * 1e-9 + 2.0,
                    "{got} vs {want}"
                );
            }
            assert_eq!(p.zero_for_one, sp > se);
        }
    }

    #[test]
    fn rebate_scales_with_collapse_and_gas_can_kill_the_trade() {
        let calm = backrun_plan(1e21 as u128, WAD_U, WAD_U * 11 / 10, 0, LN_4_WAD).unwrap();
        let crash = backrun_plan(1e21 as u128, WAD_U, WAD_U * 11 / 10, 0, 0).unwrap();
        assert_eq!(calm.lp_rebate, calm.net_profit * 8_000 / 10_000);
        assert_eq!(crash.lp_rebate, crash.net_profit * 9_500 / 10_000);
        assert_eq!(calm.lp_rebate + calm.agent_profit, calm.net_profit);

        let at_price = backrun_plan(1e21 as u128, WAD_U, WAD_U, 0, 0).unwrap();
        assert_eq!((at_price.amount0, at_price.gross_profit), (0, 0));

        let gas_eats_it = backrun_plan(1e21 as u128, WAD_U, WAD_U * 11 / 10, u128::MAX, 0).unwrap();
        assert_eq!((gas_eats_it.net_profit, gas_eats_it.agent_profit), (0, 0));
        assert_eq!(
            backrun_plan(1, 0, WAD_U, 0, 0),
            Err(BackrunError::ZeroPrice)
        );
    }
}
