# Explicit client-row-only Excel presentation

D195 implements the supplied bill-rate absorption direction as an optional output presentation, not a new costing engine or a default. The standard client copy, proposal and saved estimate stay unchanged. The UI warns that per-row rates can differ from those other outputs. This does not establish same-row all-output or Rev04 parity.

Only a client bill with unique nonempty references, descriptions, positive quantities and units is eligible. Unreferenced rows must be explicitly classified Preliminaries; no description guessing. Negative/unknown amounts, unknown types/percentages and recipients without positive measured amounts refuse with a review message. Zero-priced referenced rows remain zero. PC/provisional client rows retain their penny face value and receive no allocation.

The canonical existing contract sum less client face-value allowances is distributed over positive measured client rows, weighted by their rounded source amounts. Integer-penny quotients are allocated first; residual pennies go to descending fractional remainders, with original row order as tie-break. No extra priced preliminaries or rounding row is added. Each resulting rate must reproduce its line total to pennies at supported eight-decimal precision; otherwise refuse. The serialized sheet preserves client row order/ref/quantity/unit, displays only contract/VAT totals, and has no internal margin rows or metadata.

Explicit and percentage preliminaries, overhead, risk, profit and discount are already in the canonical contract sum; they are neither inferred nor recomputed by the allocator. Referenced preliminaries remain client rows. The change does not assign provenance to resource costs or turn a sell import into cost; held376 handles explicit import basis separately.

Synthetic12/55 tests pin row shape, face values, source immutability, serialization/read-back, rate multiplication and total agreement. Original legacy export remains unchanged. The supplied commercial example is Rev0 evidence, not proof of any Rev04 identity or inputs. No private workbook data is committed. No save, SQL, schema or hosted action is required.
