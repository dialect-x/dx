// Pin unqualified launcher calls to the independent reference compiler.
// An explicit --compiler still selects the candidate in the same comparison.
delete process.env.DX_COMPILER
process.env.DX_MOONBIT = '1'
