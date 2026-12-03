// Vendored pixelfx core entry shim.
//
// The vendored effect sources below are byte-identical copies of pixelfx at the pinned commit
// 5294518ce7c72e48b6100a744596e0acf57f2826 (MIT, see ../PROVENANCE.md). Upstream imports the core as the
// relative URL "../../core/index.js"; this shim resolves that specifier to the repository runtime copy
// (runtime/core/index.js), which `docs/08-html-runtime.md` keeps as a byte-identical copy of the upstream
// core at the same commit (only the finite-number guard in painter.js differs, and the sandbox copy carries
// the same patch). Keeping the shim instead of copying 15 core files means the vendored effect sources stay
// byte-identical to upstream.
export * from "../../../../../../../runtime/core/index.js";