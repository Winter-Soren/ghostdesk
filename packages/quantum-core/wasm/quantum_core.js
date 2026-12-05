/* @ts-self-types="./quantum_core.d.ts" */

export class EntropyReport {
    static __wrap(ptr) {
        const obj = Object.create(EntropyReport.prototype);
        obj.__wbg_ptr = ptr;
        EntropyReportFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        EntropyReportFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_entropyreport_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    get coherenceGap() {
        const ret = wasm.__wbg_get_entropyreport_coherenceGap(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {string}
     */
    get collapseRatioWad() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.__wbg_get_entropyreport_collapseRatioWad(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {number}
     */
    get dynamicFeePips() {
        const ret = wasm.__wbg_get_entropyreport_dynamicFeePips(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {Float64Array}
     */
    get eigenvalues() {
        const ret = wasm.__wbg_get_entropyreport_eigenvalues(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * @returns {string}
     */
    get entropyWad() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.__wbg_get_entropyreport_entropyWad(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {number}
     */
    get entropy() {
        const ret = wasm.__wbg_get_entropyreport_entropy(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {boolean}
     */
    get preCrashAlert() {
        const ret = wasm.__wbg_get_entropyreport_preCrashAlert(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    get primeFeePips() {
        const ret = wasm.__wbg_get_entropyreport_primeFeePips(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    get rebateBps() {
        const ret = wasm.__wbg_get_entropyreport_rebateBps(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {string}
     */
    get relativeEntWad() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.__wbg_get_entropyreport_relativeEntWad(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {Float64Array}
     */
    get rho() {
        const ret = wasm.__wbg_get_entropyreport_rho(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * @returns {number}
     */
    get shannon() {
        const ret = wasm.__wbg_get_entropyreport_shannon(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set coherenceGap(arg0) {
        wasm.__wbg_set_entropyreport_coherenceGap(this.__wbg_ptr, arg0);
    }
    /**
     * @param {string} arg0
     */
    set collapseRatioWad(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_entropyreport_collapseRatioWad(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {number} arg0
     */
    set dynamicFeePips(arg0) {
        wasm.__wbg_set_entropyreport_dynamicFeePips(this.__wbg_ptr, arg0);
    }
    /**
     * @param {Float64Array | number[]} arg0
     */
    set eigenvalues(arg0) {
        const ptr0 = passArrayF64ToWasm0(arg0, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_entropyreport_eigenvalues(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {string} arg0
     */
    set entropyWad(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_entropyreport_entropyWad(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {number} arg0
     */
    set entropy(arg0) {
        wasm.__wbg_set_entropyreport_entropy(this.__wbg_ptr, arg0);
    }
    /**
     * @param {boolean} arg0
     */
    set preCrashAlert(arg0) {
        wasm.__wbg_set_entropyreport_preCrashAlert(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set primeFeePips(arg0) {
        wasm.__wbg_set_entropyreport_primeFeePips(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set rebateBps(arg0) {
        wasm.__wbg_set_entropyreport_rebateBps(this.__wbg_ptr, arg0);
    }
    /**
     * @param {string} arg0
     */
    set relativeEntWad(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_entropyreport_relativeEntWad(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {Float64Array | number[]} arg0
     */
    set rho(arg0) {
        const ptr0 = passArrayF64ToWasm0(arg0, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_entropyreport_rho(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {number} arg0
     */
    set shannon(arg0) {
        wasm.__wbg_set_entropyreport_shannon(this.__wbg_ptr, arg0);
    }
}
if (Symbol.dispose) EntropyReport.prototype[Symbol.dispose] = EntropyReport.prototype.free;

/**
 * What one Lüders query revealed; the post-state's full report comes from `analyzeDensity(rhoPost)`.
 */
export class LudersQuery {
    static __wrap(ptr) {
        const obj = Object.create(LudersQuery.prototype);
        obj.__wbg_ptr = ptr;
        LudersQueryFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        LudersQueryFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_ludersquery_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    get deltaS() {
        const ret = wasm.__wbg_get_ludersquery_deltaS(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get entropyBefore() {
        const ret = wasm.__wbg_get_ludersquery_entropyBefore(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {boolean}
     */
    get isStaleSlaViolation() {
        const ret = wasm.__wbg_get_ludersquery_isStaleSlaViolation(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    get probability() {
        const ret = wasm.__wbg_get_ludersquery_probability(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {Float64Array}
     */
    get rhoPost() {
        const ret = wasm.__wbg_get_ludersquery_rhoPost(this.__wbg_ptr);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    /**
     * @param {number} arg0
     */
    set deltaS(arg0) {
        wasm.__wbg_set_ludersquery_deltaS(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set entropyBefore(arg0) {
        wasm.__wbg_set_ludersquery_entropyBefore(this.__wbg_ptr, arg0);
    }
    /**
     * @param {boolean} arg0
     */
    set isStaleSlaViolation(arg0) {
        wasm.__wbg_set_ludersquery_isStaleSlaViolation(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set probability(arg0) {
        wasm.__wbg_set_ludersquery_probability(this.__wbg_ptr, arg0);
    }
    /**
     * @param {Float64Array | number[]} arg0
     */
    set rhoPost(arg0) {
        const ptr0 = passArrayF64ToWasm0(arg0, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_ludersquery_rhoPost(this.__wbg_ptr, ptr0, len0);
    }
}
if (Symbol.dispose) LudersQuery.prototype[Symbol.dispose] = LudersQuery.prototype.free;

export class MpsRisk {
    static __wrap(ptr) {
        const obj = Object.create(MpsRisk.prototype);
        obj.__wbg_ptr = ptr;
        MpsRiskFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        MpsRiskFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_mpsrisk_free(ptr, 0);
    }
    /**
     * @returns {string}
     */
    get mpsCommitmentHash() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.__wbg_get_mpsrisk_mpsCommitmentHash(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {string}
     */
    get recommendedAction() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.__wbg_get_mpsrisk_recommendedAction(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {number}
     */
    get toxicityScore() {
        const ret = wasm.__wbg_get_mpsrisk_toxicityScore(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {string} arg0
     */
    set mpsCommitmentHash(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_mpsrisk_mpsCommitmentHash(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {string} arg0
     */
    set recommendedAction(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_mpsrisk_recommendedAction(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {number} arg0
     */
    set toxicityScore(arg0) {
        wasm.__wbg_set_mpsrisk_toxicityScore(this.__wbg_ptr, arg0);
    }
}
if (Symbol.dispose) MpsRisk.prototype[Symbol.dispose] = MpsRisk.prototype.free;

export class PhotonSeed {
    static __wrap(ptr) {
        const obj = Object.create(PhotonSeed.prototype);
        obj.__wbg_ptr = ptr;
        PhotonSeedFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        PhotonSeedFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_photonseed_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    get fanoFactor() {
        const ret = wasm.__wbg_get_photonseed_fanoFactor(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get frameCount() {
        const ret = wasm.__wbg_get_photonseed_frameCount(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {Uint32Array}
     */
    get histogram() {
        const ret = wasm.__wbg_get_photonseed_histogram(this.__wbg_ptr);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {string}
     */
    get masterSeed() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.__wbg_get_photonseed_masterSeed(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @returns {number}
     */
    get meanBrightness() {
        const ret = wasm.__wbg_get_photonseed_meanBrightness(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get minEntropyBits() {
        const ret = wasm.__wbg_get_photonseed_minEntropyBits(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set fanoFactor(arg0) {
        wasm.__wbg_set_photonseed_fanoFactor(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set frameCount(arg0) {
        wasm.__wbg_set_photonseed_frameCount(this.__wbg_ptr, arg0);
    }
    /**
     * @param {Uint32Array | number[]} arg0
     */
    set histogram(arg0) {
        const ptr0 = passArray32ToWasm0(arg0, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_photonseed_histogram(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {string} arg0
     */
    set masterSeed(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_photonseed_masterSeed(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {number} arg0
     */
    set meanBrightness(arg0) {
        wasm.__wbg_set_photonseed_meanBrightness(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set minEntropyBits(arg0) {
        wasm.__wbg_set_photonseed_minEntropyBits(this.__wbg_ptr, arg0);
    }
}
if (Symbol.dispose) PhotonSeed.prototype[Symbol.dispose] = PhotonSeed.prototype.free;

/**
 * `beforeSwap` v2 fee for one swap, in pips.
 */
export class SwapFee {
    static __wrap(ptr) {
        const obj = Object.create(SwapFee.prototype);
        obj.__wbg_ptr = ptr;
        SwapFeeFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        SwapFeeFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_swapfee_free(ptr, 0);
    }
    /**
     * @returns {number}
     */
    get feePips() {
        const ret = wasm.__wbg_get_swapfee_feePips(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @returns {number}
     */
    get ilReservePips() {
        const ret = wasm.__wbg_get_swapfee_ilReservePips(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} arg0
     */
    set feePips(arg0) {
        wasm.__wbg_set_swapfee_feePips(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set ilReservePips(arg0) {
        wasm.__wbg_set_swapfee_ilReservePips(this.__wbg_ptr, arg0);
    }
}
if (Symbol.dispose) SwapFee.prototype[Symbol.dispose] = SwapFee.prototype.free;

export class WotsSignature {
    static __wrap(ptr) {
        const obj = Object.create(WotsSignature.prototype);
        obj.__wbg_ptr = ptr;
        WotsSignatureFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        WotsSignatureFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_wotssignature_free(ptr, 0);
    }
    /**
     * @returns {string[]}
     */
    get proof() {
        const ret = wasm.__wbg_get_wotssignature_proof(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {string}
     */
    get signature() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.__wbg_get_wotssignature_signature(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {string[]} arg0
     */
    set proof(arg0) {
        const ptr0 = passArrayJsValueToWasm0(arg0, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_wotssignature_proof(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {string} arg0
     */
    set signature(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_wotssignature_signature(this.__wbg_ptr, ptr0, len0);
    }
}
if (Symbol.dispose) WotsSignature.prototype[Symbol.dispose] = WotsSignature.prototype.free;

export class WotsVaultInfo {
    static __wrap(ptr) {
        const obj = Object.create(WotsVaultInfo.prototype);
        obj.__wbg_ptr = ptr;
        WotsVaultInfoFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        WotsVaultInfoFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_wotsvaultinfo_free(ptr, 0);
    }
    /**
     * @returns {string[]}
     */
    get leaves() {
        const ret = wasm.__wbg_get_wotsvaultinfo_leaves(this.__wbg_ptr);
        var v1 = getArrayJsValueFromWasm0(ret[0], ret[1]);
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {string}
     */
    get root() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.__wbg_get_wotsvaultinfo_root(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {string[]} arg0
     */
    set leaves(arg0) {
        const ptr0 = passArrayJsValueToWasm0(arg0, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_wotsvaultinfo_leaves(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {string} arg0
     */
    set root(arg0) {
        const ptr0 = passStringToWasm0(arg0, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.__wbg_set_wotsvaultinfo_root(this.__wbg_ptr, ptr0, len0);
    }
}
if (Symbol.dispose) WotsVaultInfo.prototype[Symbol.dispose] = WotsVaultInfo.prototype.free;

/**
 * Entropy report of a caller-supplied density matrix (validated first).
 * @param {Float64Array | number[]} rho
 * @returns {EntropyReport}
 */
export function analyzeDensity(rho) {
    const ptr0 = passArrayF64ToWasm0(rho, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.analyzeDensity(ptr0, len0);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return EntropyReport.__wrap(ret[0]);
}

/**
 * @param {Uint8Array} master_seed
 * @param {number} agent_id
 * @param {Uint8Array | number[]} policies
 * @returns {WotsVaultInfo}
 */
export function buildWotsVault(master_seed, agent_id, policies) {
    const val3 = +agent_id;
    let ptr0, len0, ptr1, len1;
    try {
        ptr0 = passArray8ToWasm0(master_seed, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArray8ToWasm0(policies, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
        throw e;
    }
    const ret = wasm.buildWotsVault(ptr0, len0, master_seed, val3, ptr1, len1);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return WotsVaultInfo.__wrap(ret[0]);
}

/**
 * Gibbs state of `hamiltonian` at inverse temperature `beta`, then S(ρ), Shannon H, gap.
 * @param {Float64Array | number[]} hamiltonian
 * @param {number} beta
 * @returns {EntropyReport}
 */
export function entropy(hamiltonian, beta) {
    const val2 = +beta;
    const ptr0 = passArrayF64ToWasm0(hamiltonian, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.entropy(ptr0, len0, val2);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return EntropyReport.__wrap(ret[0]);
}

/**
 * Fails closed on saturated exposure or below `photon::MIN_ENTROPY_BITS`.
 * @param {Uint8Array | number[]} samples
 * @returns {PhotonSeed}
 */
export function extractPhotonSeed(samples) {
    const ptr0 = passArray8ToWasm0(samples, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.extractPhotonSeed(ptr0, len0);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return PhotonSeed.__wrap(ret[0]);
}

/**
 * @returns {Uint8Array}
 */
export function labCmosFrames() {
    const ret = wasm.labCmosFrames();
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

/**
 * Lüders update of `rho` by `projector`, with ΔS and the stale-SLA flag.
 * @param {Float64Array | number[]} rho
 * @param {Float64Array | number[]} projector
 * @returns {LudersQuery}
 */
export function ludersQuery(rho, projector) {
    let ptr0, len0, ptr1, len1;
    try {
        ptr0 = passArrayF64ToWasm0(rho, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArrayF64ToWasm0(projector, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 8, 8); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 8, 8); }
        throw e;
    }
    const ret = wasm.ludersQuery(ptr0, len0, ptr1, len1);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return LudersQuery.__wrap(ret[0]);
}

/**
 * ρ from market observation: `imbalances` 4, `corr` and `phase` 4×4 real, `liquidity_temp_b` > 0.
 * @param {Float64Array | number[]} imbalances
 * @param {Float64Array | number[]} corr
 * @param {Float64Array | number[]} phase
 * @param {number} liquidity_temp_b
 * @returns {EntropyReport}
 */
export function marketEntropy(imbalances, corr, phase, liquidity_temp_b) {
    const val4 = +liquidity_temp_b;
    let ptr0, len0, ptr1, len1, ptr2, len2;
    try {
        ptr0 = passArrayF64ToWasm0(imbalances, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArrayF64ToWasm0(corr, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
        ptr2 = passArrayF64ToWasm0(phase, wasm.__wbindgen_malloc);
        len2 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 8, 8); }
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 8, 8); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 8, 8); }
        throw e;
    }
    const ret = wasm.marketEntropy(ptr0, len0, ptr1, len1, ptr2, len2, val4);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return EntropyReport.__wrap(ret[0]);
}

/**
 * `features = [swapSizeNorm, poolImbalance, entropy (nats), coherenceGap (nats)]`.
 * @param {Float64Array | number[]} features
 * @returns {MpsRisk}
 */
export function mpsRisk(features) {
    const ptr0 = passArrayF64ToWasm0(features, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.mpsRisk(ptr0, len0);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return MpsRisk.__wrap(ret[0]);
}

/**
 * `attested_entropy_wad` is a decimal wad string, or `undefined` when no fresh attestation exists.
 * @param {string | null | undefined} attested_entropy_wad
 * @param {boolean} rebalancing
 * @param {boolean} prime
 * @returns {SwapFee}
 */
export function swapFee(attested_entropy_wad, rebalancing, prime) {
    const val2 = +rebalancing;
    const val3 = +prime;
    var ptr0 = isLikeNone(attested_entropy_wad) ? 0 : passStringToWasm0(attested_entropy_wad, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    var len0 = WASM_VECTOR_LEN;
    const ret = wasm.swapFee(ptr0, len0, val2, val3);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return SwapFee.__wrap(ret[0]);
}

/**
 * @param {number} toxicity_score
 * @param {number} executed_bid_aggression
 * @returns {boolean}
 */
export function verifyMpsAdherence(toxicity_score, executed_bid_aggression) {
    const ret = wasm.verifyMpsAdherence(toxicity_score, executed_bid_aggression);
    return ret !== 0;
}

/**
 * @param {Uint8Array} master_seed
 * @param {number} agent_id
 * @param {Uint8Array | number[]} policies
 * @param {number} leaf_index
 * @param {Uint8Array | number[]} message
 * @returns {WotsSignature}
 */
export function wotsSign(master_seed, agent_id, policies, leaf_index, message) {
    const val4 = +agent_id;
    const val5 = +leaf_index;
    let ptr0, len0, ptr1, len1, ptr2, len2;
    try {
        ptr0 = passArray8ToWasm0(master_seed, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArray8ToWasm0(policies, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
        ptr2 = passArray8ToWasm0(message, wasm.__wbindgen_malloc);
        len2 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 1, 1); }
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
        throw e;
    }
    const ret = wasm.wotsSign(ptr0, len0, master_seed, val4, ptr1, len1, val5, ptr2, len2);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return WotsSignature.__wrap(ret[0]);
}

/**
 * `proof` is the `TREE_HEIGHT` siblings concatenated, leaf level first.
 * @param {Uint8Array | number[]} root
 * @param {number} agent_id
 * @param {number} leaf_index
 * @param {Uint8Array | number[]} policy_bytes
 * @param {Uint8Array | number[]} message
 * @param {Uint8Array | number[]} signature
 * @param {Uint8Array | number[]} proof
 * @returns {boolean}
 */
export function wotsVerify(root, agent_id, leaf_index, policy_bytes, message, signature, proof) {
    const val6 = +agent_id;
    const val7 = +leaf_index;
    let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4;
    try {
        ptr0 = passArray8ToWasm0(root, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArray8ToWasm0(policy_bytes, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
        ptr2 = passArray8ToWasm0(message, wasm.__wbindgen_malloc);
        len2 = WASM_VECTOR_LEN;
        ptr3 = passArray8ToWasm0(signature, wasm.__wbindgen_malloc);
        len3 = WASM_VECTOR_LEN;
        ptr4 = passArray8ToWasm0(proof, wasm.__wbindgen_malloc);
        len4 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr4) { wasm.__wbindgen_free(ptr4, len4 * 1, 1); }
        if (ptr3) { wasm.__wbindgen_free(ptr3, len3 * 1, 1); }
        if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 1, 1); }
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 1, 1); }
        throw e;
    }
    const ret = wasm.wotsVerify(ptr0, len0, val6, val7, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4);
    if (ret[2]) {
        throw takeFromExternrefTable0(ret[1]);
    }
    return ret[0] !== 0;
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg_Error_208446807d0d1e30: function(arg0, arg1) {
            const ret = Error(getStringFromWasm0(arg0, arg1));
            return ret;
        },
        __wbg___wbindgen_copy_to_typed_array_680b191e71920dc1: function(arg0, arg1, arg2) {
            new Uint8Array(arg2.buffer, arg2.byteOffset, arg2.byteLength).set(getArrayU8FromWasm0(arg0, arg1));
        },
        __wbg___wbindgen_string_get_7ce8eee7fd327545: function(arg0, arg1) {
            const obj = arg1;
            const ret = typeof(obj) === 'string' ? obj : undefined;
            var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            var len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
            getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
        },
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_generic_0000000000000001: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./quantum_core_bg.js": import0,
    };
}

const EntropyReportFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_entropyreport_free(ptr, 1));
const LudersQueryFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_ludersquery_free(ptr, 1));
const MpsRiskFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_mpsrisk_free(ptr, 1));
const PhotonSeedFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_photonseed_free(ptr, 1));
const SwapFeeFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_swapfee_free(ptr, 1));
const WotsSignatureFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_wotssignature_free(ptr, 1));
const WotsVaultInfoFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_wotsvaultinfo_free(ptr, 1));

function addToExternrefTable0(obj) {
    const idx = wasm.__externref_table_alloc();
    wasm.__wbindgen_externrefs.set(idx, obj);
    return idx;
}

function getArrayF64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

function getArrayJsValueFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    const mem = getDataViewMemory0();
    const result = [];
    for (let i = ptr; i < ptr + 4 * len; i += 4) {
        result.push(wasm.__wbindgen_externrefs.get(mem.getUint32(i, true)));
    }
    wasm.__externref_drop_slice(ptr, len);
    return result;
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

function passArray32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getUint32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayF64ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 8, 8) >>> 0;
    getFloat64ArrayMemory0().set(arg, ptr / 8);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayJsValueToWasm0(array, malloc) {
    const ptr = malloc(array.length * 4, 4) >>> 0;
    for (let i = 0; i < array.length; i++) {
        const add = addToExternrefTable0(array[i]);
        getDataViewMemory0().setUint32(ptr + 4 * i, add, true);
    }
    WASM_VECTOR_LEN = array.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat64ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('quantum_core_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
