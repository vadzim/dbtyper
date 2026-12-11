export declare const db: import("dbtyper").DataBase<
	{
		defaultSchema: "main"
		schemas: {
			main: {
				sets: {
					users: {
						kind: "table"
						columns: {
							email: {
								type: "text"
								arg: null
								nullable: true
							}
							id: import("../../../dist/src/parser/parse-create-table.js").NotNullType<{
								type: "integer"
								arg: null
								nullable: true
							}>
							name: {
								type: "text"
								arg: null
								nullable: false
							}
						}
						column_facts: {
							id: {
								nullability: "not_null"
								default: true
							}
							name: {
								nullability: "not_null"
							}
						}
						constraints: {}
					} & {
						rowid_table: true
					} & {
						rowid_alias: "id"
					} & {
						order: ["id", "name", "email"]
					}
				}
				types: {}
			}
			temp: {
				sets: {}
				types: {}
			}
		}
	} & {
		dialect: "sqlite"
	},
	import("dbtyper/sqlite").SqliteDriver<false, true>
>
//# sourceMappingURL=exported-db.d.ts.map
