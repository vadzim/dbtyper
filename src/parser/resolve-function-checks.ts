import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { CatalogArgTypeError } from "./function-catalog-arg-types.ts"
import type { CatalogArityError } from "./function-catalog-arity.ts"
import type { IsTableRow } from "./function-catalog.ts"
import type { EnumPeerCheck } from "./parse-enum-checks.ts"
import type { PeerClassCheck } from "./function-catalog-peers.ts"

/**
 * The checks of a catalog row on its resolved arguments `ArgsRes` (their ASTs `Args`, of function `Name`, lowercase
 * `L`), in order: the argument count (the `arity` column, function-catalog-arity.ts), the argument types (PGT-30,
 * PGT-52, PGT-45: the `args` column, also of a table-valued function in FROM), and for a value the comparison class
 * of peer arguments (CORE-21, function-catalog-peers.ts) and the enum peers (parse-enum-checks.ts). The first error, else `null` (or the passing value of the last check). Each check reads its
 * own column of the row, so a new rule is a new row; a new check is a step here, not in the resolver (#343).
 *
 * Why a written-out chain and not a table of checks walked in order: the walk cost 36,000 more instantiations on
 * `tsconfig.test.json` (+0.08%) for three entries, and every function call pays it (TLVL-1).
 */
export type RowCheckError<
	Name extends string,
	Row,
	ArgsRes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Db,
	L extends string,
> =
	CatalogArityError<Row, ArgsRes, L> extends infer Arity extends DbtyperErrorShape
		? Arity
		: CatalogArgTypeError<Row, ArgsRes, Args, Name> extends infer Typed extends DbtyperErrorShape
			? Typed
			: IsTableRow<Row> extends true
				? null
				: PeerClassCheck<Db, Row, ArgsRes, Args> extends infer Peer extends DbtyperErrorShape
					? Peer
					: EnumPeerCheck<Db, L, ArgsRes, Args>
