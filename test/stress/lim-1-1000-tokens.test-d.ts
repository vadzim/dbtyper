// Check LIM-1 (verification/limits.md, spec e89af0a): in both dialects, one `query` each of exactly 1,000 tokens: a long
// select list, a WHERE of AND/OR comparisons, many joins, an INSERT … VALUES of many rows → the expected row types.
// Skipped until #446 is implemented. Token count: no trailing semicolon; each statement is 1,000 lexer tokens.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pgSelect = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (a integer not null primary key);`)
	.database()
const pgJoins = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table t1 (a integer not null primary key); create table t2 (a integer not null primary key); create table t3 (a integer not null primary key); create table t4 (a integer not null primary key); create table t5 (a integer not null primary key); create table t6 (a integer not null primary key); create table t7 (a integer not null primary key); create table t8 (a integer not null primary key); create table t9 (a integer not null primary key); create table t10 (a integer not null primary key); create table t11 (a integer not null primary key); create table t12 (a integer not null primary key); create table t13 (a integer not null primary key); create table t14 (a integer not null primary key); create table t15 (a integer not null primary key); create table t16 (a integer not null primary key); create table t17 (a integer not null primary key); create table t18 (a integer not null primary key); create table t19 (a integer not null primary key); create table t20 (a integer not null primary key); create table t21 (a integer not null primary key); create table t22 (a integer not null primary key); create table t23 (a integer not null primary key); create table t24 (a integer not null primary key); create table t25 (a integer not null primary key); create table t26 (a integer not null primary key); create table t27 (a integer not null primary key); create table t28 (a integer not null primary key); create table t29 (a integer not null primary key); create table t30 (a integer not null primary key); create table t31 (a integer not null primary key); create table t32 (a integer not null primary key); create table t33 (a integer not null primary key); create table t34 (a integer not null primary key); create table t35 (a integer not null primary key); create table t36 (a integer not null primary key); create table t37 (a integer not null primary key); create table t38 (a integer not null primary key); create table t39 (a integer not null primary key); create table t40 (a integer not null primary key); create table t41 (a integer not null primary key); create table t42 (a integer not null primary key); create table t43 (a integer not null primary key); create table t44 (a integer not null primary key); create table t45 (a integer not null primary key); create table t46 (a integer not null primary key); create table t47 (a integer not null primary key); create table t48 (a integer not null primary key); create table t49 (a integer not null primary key); create table t50 (a integer not null primary key); create table t51 (a integer not null primary key); create table t52 (a integer not null primary key); create table t53 (a integer not null primary key); create table t54 (a integer not null primary key); create table t55 (a integer not null primary key); create table t56 (a integer not null primary key); create table t57 (a integer not null primary key); create table t58 (a integer not null primary key); create table t59 (a integer not null primary key); create table t60 (a integer not null primary key); create table t61 (a integer not null primary key); create table t62 (a integer not null primary key); create table t63 (a integer not null primary key); create table t64 (a integer not null primary key); create table t65 (a integer not null primary key); create table t66 (a integer not null primary key); create table t67 (a integer not null primary key); create table t68 (a integer not null primary key); create table t69 (a integer not null primary key); create table t70 (a integer not null primary key); create table t71 (a integer not null primary key); create table t72 (a integer not null primary key); create table t73 (a integer not null primary key); create table t74 (a integer not null primary key); create table t75 (a integer not null primary key); create table t76 (a integer not null primary key); create table t77 (a integer not null primary key); create table t78 (a integer not null primary key); create table t79 (a integer not null primary key); create table t80 (a integer not null primary key); create table t81 (a integer not null primary key); create table t82 (a integer not null primary key); create table t83 (a integer not null primary key); create table t84 (a integer not null primary key); create table t85 (a integer not null primary key); create table t86 (a integer not null primary key); create table t87 (a integer not null primary key); create table t88 (a integer not null primary key); create table t89 (a integer not null primary key); create table t90 (a integer not null primary key); create table t91 (a integer not null primary key); create table t92 (a integer not null primary key); create table t93 (a integer not null primary key); create table t94 (a integer not null primary key); create table t95 (a integer not null primary key); create table t96 (a integer not null primary key); create table t97 (a integer not null primary key); create table t98 (a integer not null primary key); create table t99 (a integer not null primary key); create table t100 (a integer not null primary key);`,
	)
	.database()
const pgInsert = sqlMigrations({ driver: mockDriver })
	.apply(`create table ins (a integer primary key, b text not null);`)
	.database()

// Check LIM-1 (pg): select list of 249 items, 1,000 tokens
const _pgList = await pgSelect.query(
	`select a as c1, a as c2, a as c3, a as c4, a as c5, a as c6, a as c7, a as c8, a as c9, a as c10, a as c11, a as c12, a as c13, a as c14, a as c15, a as c16, a as c17, a as c18, a as c19, a as c20, a as c21, a as c22, a as c23, a as c24, a as c25, a as c26, a as c27, a as c28, a as c29, a as c30, a as c31, a as c32, a as c33, a as c34, a as c35, a as c36, a as c37, a as c38, a as c39, a as c40, a as c41, a as c42, a as c43, a as c44, a as c45, a as c46, a as c47, a as c48, a as c49, a as c50, a as c51, a as c52, a as c53, a as c54, a as c55, a as c56, a as c57, a as c58, a as c59, a as c60, a as c61, a as c62, a as c63, a as c64, a as c65, a as c66, a as c67, a as c68, a as c69, a as c70, a as c71, a as c72, a as c73, a as c74, a as c75, a as c76, a as c77, a as c78, a as c79, a as c80, a as c81, a as c82, a as c83, a as c84, a as c85, a as c86, a as c87, a as c88, a as c89, a as c90, a as c91, a as c92, a as c93, a as c94, a as c95, a as c96, a as c97, a as c98, a as c99, a as c100, a as c101, a as c102, a as c103, a as c104, a as c105, a as c106, a as c107, a as c108, a as c109, a as c110, a as c111, a as c112, a as c113, a as c114, a as c115, a as c116, a as c117, a as c118, a as c119, a as c120, a as c121, a as c122, a as c123, a as c124, a as c125, a as c126, a as c127, a as c128, a as c129, a as c130, a as c131, a as c132, a as c133, a as c134, a as c135, a as c136, a as c137, a as c138, a as c139, a as c140, a as c141, a as c142, a as c143, a as c144, a as c145, a as c146, a as c147, a as c148, a as c149, a as c150, a as c151, a as c152, a as c153, a as c154, a as c155, a as c156, a as c157, a as c158, a as c159, a as c160, a as c161, a as c162, a as c163, a as c164, a as c165, a as c166, a as c167, a as c168, a as c169, a as c170, a as c171, a as c172, a as c173, a as c174, a as c175, a as c176, a as c177, a as c178, a as c179, a as c180, a as c181, a as c182, a as c183, a as c184, a as c185, a as c186, a as c187, a as c188, a as c189, a as c190, a as c191, a as c192, a as c193, a as c194, a as c195, a as c196, a as c197, a as c198, a as c199, a as c200, a as c201, a as c202, a as c203, a as c204, a as c205, a as c206, a as c207, a as c208, a as c209, a as c210, a as c211, a as c212, a as c213, a as c214, a as c215, a as c216, a as c217, a as c218, a as c219, a as c220, a as c221, a as c222, a as c223, a as c224, a as c225, a as c226, a as c227, a as c228, a as c229, a as c230, a as c231, a as c232, a as c233, a as c234, a as c235, a as c236, a as c237, a as c238, a as c239, a as c240, a as c241, a as c242, a as c243, a as c244, a as c245, a as c246, a as c247, a as c248, a as c249 from t limit 1`,
)
expectType<typeof _pgList>(
	toBe<
		{
			c1: number
			c2: number
			c3: number
			c4: number
			c5: number
			c6: number
			c7: number
			c8: number
			c9: number
			c10: number
			c11: number
			c12: number
			c13: number
			c14: number
			c15: number
			c16: number
			c17: number
			c18: number
			c19: number
			c20: number
			c21: number
			c22: number
			c23: number
			c24: number
			c25: number
			c26: number
			c27: number
			c28: number
			c29: number
			c30: number
			c31: number
			c32: number
			c33: number
			c34: number
			c35: number
			c36: number
			c37: number
			c38: number
			c39: number
			c40: number
			c41: number
			c42: number
			c43: number
			c44: number
			c45: number
			c46: number
			c47: number
			c48: number
			c49: number
			c50: number
			c51: number
			c52: number
			c53: number
			c54: number
			c55: number
			c56: number
			c57: number
			c58: number
			c59: number
			c60: number
			c61: number
			c62: number
			c63: number
			c64: number
			c65: number
			c66: number
			c67: number
			c68: number
			c69: number
			c70: number
			c71: number
			c72: number
			c73: number
			c74: number
			c75: number
			c76: number
			c77: number
			c78: number
			c79: number
			c80: number
			c81: number
			c82: number
			c83: number
			c84: number
			c85: number
			c86: number
			c87: number
			c88: number
			c89: number
			c90: number
			c91: number
			c92: number
			c93: number
			c94: number
			c95: number
			c96: number
			c97: number
			c98: number
			c99: number
			c100: number
			c101: number
			c102: number
			c103: number
			c104: number
			c105: number
			c106: number
			c107: number
			c108: number
			c109: number
			c110: number
			c111: number
			c112: number
			c113: number
			c114: number
			c115: number
			c116: number
			c117: number
			c118: number
			c119: number
			c120: number
			c121: number
			c122: number
			c123: number
			c124: number
			c125: number
			c126: number
			c127: number
			c128: number
			c129: number
			c130: number
			c131: number
			c132: number
			c133: number
			c134: number
			c135: number
			c136: number
			c137: number
			c138: number
			c139: number
			c140: number
			c141: number
			c142: number
			c143: number
			c144: number
			c145: number
			c146: number
			c147: number
			c148: number
			c149: number
			c150: number
			c151: number
			c152: number
			c153: number
			c154: number
			c155: number
			c156: number
			c157: number
			c158: number
			c159: number
			c160: number
			c161: number
			c162: number
			c163: number
			c164: number
			c165: number
			c166: number
			c167: number
			c168: number
			c169: number
			c170: number
			c171: number
			c172: number
			c173: number
			c174: number
			c175: number
			c176: number
			c177: number
			c178: number
			c179: number
			c180: number
			c181: number
			c182: number
			c183: number
			c184: number
			c185: number
			c186: number
			c187: number
			c188: number
			c189: number
			c190: number
			c191: number
			c192: number
			c193: number
			c194: number
			c195: number
			c196: number
			c197: number
			c198: number
			c199: number
			c200: number
			c201: number
			c202: number
			c203: number
			c204: number
			c205: number
			c206: number
			c207: number
			c208: number
			c209: number
			c210: number
			c211: number
			c212: number
			c213: number
			c214: number
			c215: number
			c216: number
			c217: number
			c218: number
			c219: number
			c220: number
			c221: number
			c222: number
			c223: number
			c224: number
			c225: number
			c226: number
			c227: number
			c228: number
			c229: number
			c230: number
			c231: number
			c232: number
			c233: number
			c234: number
			c235: number
			c236: number
			c237: number
			c238: number
			c239: number
			c240: number
			c241: number
			c242: number
			c243: number
			c244: number
			c245: number
			c246: number
			c247: number
			c248: number
			c249: number
		}[]
	>(),
)

// Check LIM-1 (pg): WHERE of 249 AND/OR comparisons, 1,000 tokens
const _pgWhere = await pgSelect.query(
	`select a from t where a > 1 and a > 2 or a > 3 and a > 4 or a > 5 and a > 6 or a > 7 and a > 8 or a > 9 and a > 10 or a > 11 and a > 12 or a > 13 and a > 14 or a > 15 and a > 16 or a > 17 and a > 18 or a > 19 and a > 20 or a > 21 and a > 22 or a > 23 and a > 24 or a > 25 and a > 26 or a > 27 and a > 28 or a > 29 and a > 30 or a > 31 and a > 32 or a > 33 and a > 34 or a > 35 and a > 36 or a > 37 and a > 38 or a > 39 and a > 40 or a > 41 and a > 42 or a > 43 and a > 44 or a > 45 and a > 46 or a > 47 and a > 48 or a > 49 and a > 50 or a > 51 and a > 52 or a > 53 and a > 54 or a > 55 and a > 56 or a > 57 and a > 58 or a > 59 and a > 60 or a > 61 and a > 62 or a > 63 and a > 64 or a > 65 and a > 66 or a > 67 and a > 68 or a > 69 and a > 70 or a > 71 and a > 72 or a > 73 and a > 74 or a > 75 and a > 76 or a > 77 and a > 78 or a > 79 and a > 80 or a > 81 and a > 82 or a > 83 and a > 84 or a > 85 and a > 86 or a > 87 and a > 88 or a > 89 and a > 90 or a > 91 and a > 92 or a > 93 and a > 94 or a > 95 and a > 96 or a > 97 and a > 98 or a > 99 and a > 100 or a > 101 and a > 102 or a > 103 and a > 104 or a > 105 and a > 106 or a > 107 and a > 108 or a > 109 and a > 110 or a > 111 and a > 112 or a > 113 and a > 114 or a > 115 and a > 116 or a > 117 and a > 118 or a > 119 and a > 120 or a > 121 and a > 122 or a > 123 and a > 124 or a > 125 and a > 126 or a > 127 and a > 128 or a > 129 and a > 130 or a > 131 and a > 132 or a > 133 and a > 134 or a > 135 and a > 136 or a > 137 and a > 138 or a > 139 and a > 140 or a > 141 and a > 142 or a > 143 and a > 144 or a > 145 and a > 146 or a > 147 and a > 148 or a > 149 and a > 150 or a > 151 and a > 152 or a > 153 and a > 154 or a > 155 and a > 156 or a > 157 and a > 158 or a > 159 and a > 160 or a > 161 and a > 162 or a > 163 and a > 164 or a > 165 and a > 166 or a > 167 and a > 168 or a > 169 and a > 170 or a > 171 and a > 172 or a > 173 and a > 174 or a > 175 and a > 176 or a > 177 and a > 178 or a > 179 and a > 180 or a > 181 and a > 182 or a > 183 and a > 184 or a > 185 and a > 186 or a > 187 and a > 188 or a > 189 and a > 190 or a > 191 and a > 192 or a > 193 and a > 194 or a > 195 and a > 196 or a > 197 and a > 198 or a > 199 and a > 200 or a > 201 and a > 202 or a > 203 and a > 204 or a > 205 and a > 206 or a > 207 and a > 208 or a > 209 and a > 210 or a > 211 and a > 212 or a > 213 and a > 214 or a > 215 and a > 216 or a > 217 and a > 218 or a > 219 and a > 220 or a > 221 and a > 222 or a > 223 and a > 224 or a > 225 and a > 226 or a > 227 and a > 228 or a > 229 and a > 230 or a > 231 and a > 232 or a > 233 and a > 234 or a > 235 and a > 236 or a > 237 and a > 238 or a > 239 and a > 240 or a > 241 and a > 242 or a > 243 and a > 244 or a > 245 and a > 246 or a > 247 and a > 248 or a > 249`,
)
expectType<typeof _pgWhere>(toBe<{ a: number }[]>())

// Check LIM-1 (pg): 100 tables joined, 1,000 tokens
const _pgJoins = await pgJoins.query(
	`select t1.a from t1 join t2 on t2.a = t1.a join t3 on t3.a = t1.a join t4 on t4.a = t1.a join t5 on t5.a = t1.a join t6 on t6.a = t1.a join t7 on t7.a = t1.a join t8 on t8.a = t1.a join t9 on t9.a = t1.a join t10 on t10.a = t1.a join t11 on t11.a = t1.a join t12 on t12.a = t1.a join t13 on t13.a = t1.a join t14 on t14.a = t1.a join t15 on t15.a = t1.a join t16 on t16.a = t1.a join t17 on t17.a = t1.a join t18 on t18.a = t1.a join t19 on t19.a = t1.a join t20 on t20.a = t1.a join t21 on t21.a = t1.a join t22 on t22.a = t1.a join t23 on t23.a = t1.a join t24 on t24.a = t1.a join t25 on t25.a = t1.a join t26 on t26.a = t1.a join t27 on t27.a = t1.a join t28 on t28.a = t1.a join t29 on t29.a = t1.a join t30 on t30.a = t1.a join t31 on t31.a = t1.a join t32 on t32.a = t1.a join t33 on t33.a = t1.a join t34 on t34.a = t1.a join t35 on t35.a = t1.a join t36 on t36.a = t1.a join t37 on t37.a = t1.a join t38 on t38.a = t1.a join t39 on t39.a = t1.a join t40 on t40.a = t1.a join t41 on t41.a = t1.a join t42 on t42.a = t1.a join t43 on t43.a = t1.a join t44 on t44.a = t1.a join t45 on t45.a = t1.a join t46 on t46.a = t1.a join t47 on t47.a = t1.a join t48 on t48.a = t1.a join t49 on t49.a = t1.a join t50 on t50.a = t1.a join t51 on t51.a = t1.a join t52 on t52.a = t1.a join t53 on t53.a = t1.a join t54 on t54.a = t1.a join t55 on t55.a = t1.a join t56 on t56.a = t1.a join t57 on t57.a = t1.a join t58 on t58.a = t1.a join t59 on t59.a = t1.a join t60 on t60.a = t1.a join t61 on t61.a = t1.a join t62 on t62.a = t1.a join t63 on t63.a = t1.a join t64 on t64.a = t1.a join t65 on t65.a = t1.a join t66 on t66.a = t1.a join t67 on t67.a = t1.a join t68 on t68.a = t1.a join t69 on t69.a = t1.a join t70 on t70.a = t1.a join t71 on t71.a = t1.a join t72 on t72.a = t1.a join t73 on t73.a = t1.a join t74 on t74.a = t1.a join t75 on t75.a = t1.a join t76 on t76.a = t1.a join t77 on t77.a = t1.a join t78 on t78.a = t1.a join t79 on t79.a = t1.a join t80 on t80.a = t1.a join t81 on t81.a = t1.a join t82 on t82.a = t1.a join t83 on t83.a = t1.a join t84 on t84.a = t1.a join t85 on t85.a = t1.a join t86 on t86.a = t1.a join t87 on t87.a = t1.a join t88 on t88.a = t1.a join t89 on t89.a = t1.a join t90 on t90.a = t1.a join t91 on t91.a = t1.a join t92 on t92.a = t1.a join t93 on t93.a = t1.a join t94 on t94.a = t1.a join t95 on t95.a = t1.a join t96 on t96.a = t1.a join t97 on t97.a = t1.a join t98 on t98.a = t1.a join t99 on t99.a = t1.a join t100 on t100.a = t1.a limit 1 offset 1`,
)
expectType<typeof _pgJoins>(toBe<{ a: number }[]>())

// Check LIM-1 (pg): INSERT … VALUES of 165 rows with RETURNING, 1,000 tokens
const _pgInsert = await pgInsert.query(
	`insert into ins (a, b) values (1, 'x'), (2, 'x'), (3, 'x'), (4, 'x'), (5, 'x'), (6, 'x'), (7, 'x'), (8, 'x'), (9, 'x'), (10, 'x'), (11, 'x'), (12, 'x'), (13, 'x'), (14, 'x'), (15, 'x'), (16, 'x'), (17, 'x'), (18, 'x'), (19, 'x'), (20, 'x'), (21, 'x'), (22, 'x'), (23, 'x'), (24, 'x'), (25, 'x'), (26, 'x'), (27, 'x'), (28, 'x'), (29, 'x'), (30, 'x'), (31, 'x'), (32, 'x'), (33, 'x'), (34, 'x'), (35, 'x'), (36, 'x'), (37, 'x'), (38, 'x'), (39, 'x'), (40, 'x'), (41, 'x'), (42, 'x'), (43, 'x'), (44, 'x'), (45, 'x'), (46, 'x'), (47, 'x'), (48, 'x'), (49, 'x'), (50, 'x'), (51, 'x'), (52, 'x'), (53, 'x'), (54, 'x'), (55, 'x'), (56, 'x'), (57, 'x'), (58, 'x'), (59, 'x'), (60, 'x'), (61, 'x'), (62, 'x'), (63, 'x'), (64, 'x'), (65, 'x'), (66, 'x'), (67, 'x'), (68, 'x'), (69, 'x'), (70, 'x'), (71, 'x'), (72, 'x'), (73, 'x'), (74, 'x'), (75, 'x'), (76, 'x'), (77, 'x'), (78, 'x'), (79, 'x'), (80, 'x'), (81, 'x'), (82, 'x'), (83, 'x'), (84, 'x'), (85, 'x'), (86, 'x'), (87, 'x'), (88, 'x'), (89, 'x'), (90, 'x'), (91, 'x'), (92, 'x'), (93, 'x'), (94, 'x'), (95, 'x'), (96, 'x'), (97, 'x'), (98, 'x'), (99, 'x'), (100, 'x'), (101, 'x'), (102, 'x'), (103, 'x'), (104, 'x'), (105, 'x'), (106, 'x'), (107, 'x'), (108, 'x'), (109, 'x'), (110, 'x'), (111, 'x'), (112, 'x'), (113, 'x'), (114, 'x'), (115, 'x'), (116, 'x'), (117, 'x'), (118, 'x'), (119, 'x'), (120, 'x'), (121, 'x'), (122, 'x'), (123, 'x'), (124, 'x'), (125, 'x'), (126, 'x'), (127, 'x'), (128, 'x'), (129, 'x'), (130, 'x'), (131, 'x'), (132, 'x'), (133, 'x'), (134, 'x'), (135, 'x'), (136, 'x'), (137, 'x'), (138, 'x'), (139, 'x'), (140, 'x'), (141, 'x'), (142, 'x'), (143, 'x'), (144, 'x'), (145, 'x'), (146, 'x'), (147, 'x'), (148, 'x'), (149, 'x'), (150, 'x'), (151, 'x'), (152, 'x'), (153, 'x'), (154, 'x'), (155, 'x'), (156, 'x'), (157, 'x'), (158, 'x'), (159, 'x'), (160, 'x'), (161, 'x'), (162, 'x'), (163, 'x'), (164, 'x'), (165, 'x') returning a`,
)
expectType<typeof _pgInsert>(toBe<{ a: number }[]>())

const sqliteSelect = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table t (a integer not null primary key);`)
	.database()
const sqliteJoins = sqlMigrations({ driver: sqliteDriver })
	.apply(
		`create table t1 (a integer not null primary key); create table t2 (a integer not null primary key); create table t3 (a integer not null primary key); create table t4 (a integer not null primary key); create table t5 (a integer not null primary key); create table t6 (a integer not null primary key); create table t7 (a integer not null primary key); create table t8 (a integer not null primary key); create table t9 (a integer not null primary key); create table t10 (a integer not null primary key); create table t11 (a integer not null primary key); create table t12 (a integer not null primary key); create table t13 (a integer not null primary key); create table t14 (a integer not null primary key); create table t15 (a integer not null primary key); create table t16 (a integer not null primary key); create table t17 (a integer not null primary key); create table t18 (a integer not null primary key); create table t19 (a integer not null primary key); create table t20 (a integer not null primary key); create table t21 (a integer not null primary key); create table t22 (a integer not null primary key); create table t23 (a integer not null primary key); create table t24 (a integer not null primary key); create table t25 (a integer not null primary key); create table t26 (a integer not null primary key); create table t27 (a integer not null primary key); create table t28 (a integer not null primary key); create table t29 (a integer not null primary key); create table t30 (a integer not null primary key); create table t31 (a integer not null primary key); create table t32 (a integer not null primary key); create table t33 (a integer not null primary key); create table t34 (a integer not null primary key); create table t35 (a integer not null primary key); create table t36 (a integer not null primary key); create table t37 (a integer not null primary key); create table t38 (a integer not null primary key); create table t39 (a integer not null primary key); create table t40 (a integer not null primary key); create table t41 (a integer not null primary key); create table t42 (a integer not null primary key); create table t43 (a integer not null primary key); create table t44 (a integer not null primary key); create table t45 (a integer not null primary key); create table t46 (a integer not null primary key); create table t47 (a integer not null primary key); create table t48 (a integer not null primary key); create table t49 (a integer not null primary key); create table t50 (a integer not null primary key); create table t51 (a integer not null primary key); create table t52 (a integer not null primary key); create table t53 (a integer not null primary key); create table t54 (a integer not null primary key); create table t55 (a integer not null primary key); create table t56 (a integer not null primary key); create table t57 (a integer not null primary key); create table t58 (a integer not null primary key); create table t59 (a integer not null primary key); create table t60 (a integer not null primary key); create table t61 (a integer not null primary key); create table t62 (a integer not null primary key); create table t63 (a integer not null primary key); create table t64 (a integer not null primary key); create table t65 (a integer not null primary key); create table t66 (a integer not null primary key); create table t67 (a integer not null primary key); create table t68 (a integer not null primary key); create table t69 (a integer not null primary key); create table t70 (a integer not null primary key); create table t71 (a integer not null primary key); create table t72 (a integer not null primary key); create table t73 (a integer not null primary key); create table t74 (a integer not null primary key); create table t75 (a integer not null primary key); create table t76 (a integer not null primary key); create table t77 (a integer not null primary key); create table t78 (a integer not null primary key); create table t79 (a integer not null primary key); create table t80 (a integer not null primary key); create table t81 (a integer not null primary key); create table t82 (a integer not null primary key); create table t83 (a integer not null primary key); create table t84 (a integer not null primary key); create table t85 (a integer not null primary key); create table t86 (a integer not null primary key); create table t87 (a integer not null primary key); create table t88 (a integer not null primary key); create table t89 (a integer not null primary key); create table t90 (a integer not null primary key); create table t91 (a integer not null primary key); create table t92 (a integer not null primary key); create table t93 (a integer not null primary key); create table t94 (a integer not null primary key); create table t95 (a integer not null primary key); create table t96 (a integer not null primary key); create table t97 (a integer not null primary key); create table t98 (a integer not null primary key); create table t99 (a integer not null primary key); create table t100 (a integer not null primary key);`,
	)
	.database()
const sqliteInsert = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table ins (a integer primary key, b text not null);`)
	.database()

// Check LIM-1 (sqlite): select list of 249 items, 1,000 tokens
const _sqliteList = await sqliteSelect.query(
	`select a as c1, a as c2, a as c3, a as c4, a as c5, a as c6, a as c7, a as c8, a as c9, a as c10, a as c11, a as c12, a as c13, a as c14, a as c15, a as c16, a as c17, a as c18, a as c19, a as c20, a as c21, a as c22, a as c23, a as c24, a as c25, a as c26, a as c27, a as c28, a as c29, a as c30, a as c31, a as c32, a as c33, a as c34, a as c35, a as c36, a as c37, a as c38, a as c39, a as c40, a as c41, a as c42, a as c43, a as c44, a as c45, a as c46, a as c47, a as c48, a as c49, a as c50, a as c51, a as c52, a as c53, a as c54, a as c55, a as c56, a as c57, a as c58, a as c59, a as c60, a as c61, a as c62, a as c63, a as c64, a as c65, a as c66, a as c67, a as c68, a as c69, a as c70, a as c71, a as c72, a as c73, a as c74, a as c75, a as c76, a as c77, a as c78, a as c79, a as c80, a as c81, a as c82, a as c83, a as c84, a as c85, a as c86, a as c87, a as c88, a as c89, a as c90, a as c91, a as c92, a as c93, a as c94, a as c95, a as c96, a as c97, a as c98, a as c99, a as c100, a as c101, a as c102, a as c103, a as c104, a as c105, a as c106, a as c107, a as c108, a as c109, a as c110, a as c111, a as c112, a as c113, a as c114, a as c115, a as c116, a as c117, a as c118, a as c119, a as c120, a as c121, a as c122, a as c123, a as c124, a as c125, a as c126, a as c127, a as c128, a as c129, a as c130, a as c131, a as c132, a as c133, a as c134, a as c135, a as c136, a as c137, a as c138, a as c139, a as c140, a as c141, a as c142, a as c143, a as c144, a as c145, a as c146, a as c147, a as c148, a as c149, a as c150, a as c151, a as c152, a as c153, a as c154, a as c155, a as c156, a as c157, a as c158, a as c159, a as c160, a as c161, a as c162, a as c163, a as c164, a as c165, a as c166, a as c167, a as c168, a as c169, a as c170, a as c171, a as c172, a as c173, a as c174, a as c175, a as c176, a as c177, a as c178, a as c179, a as c180, a as c181, a as c182, a as c183, a as c184, a as c185, a as c186, a as c187, a as c188, a as c189, a as c190, a as c191, a as c192, a as c193, a as c194, a as c195, a as c196, a as c197, a as c198, a as c199, a as c200, a as c201, a as c202, a as c203, a as c204, a as c205, a as c206, a as c207, a as c208, a as c209, a as c210, a as c211, a as c212, a as c213, a as c214, a as c215, a as c216, a as c217, a as c218, a as c219, a as c220, a as c221, a as c222, a as c223, a as c224, a as c225, a as c226, a as c227, a as c228, a as c229, a as c230, a as c231, a as c232, a as c233, a as c234, a as c235, a as c236, a as c237, a as c238, a as c239, a as c240, a as c241, a as c242, a as c243, a as c244, a as c245, a as c246, a as c247, a as c248, a as c249 from t limit 1`,
)
expectType<typeof _sqliteList>(
	toBe<
		{
			c1: number
			c2: number
			c3: number
			c4: number
			c5: number
			c6: number
			c7: number
			c8: number
			c9: number
			c10: number
			c11: number
			c12: number
			c13: number
			c14: number
			c15: number
			c16: number
			c17: number
			c18: number
			c19: number
			c20: number
			c21: number
			c22: number
			c23: number
			c24: number
			c25: number
			c26: number
			c27: number
			c28: number
			c29: number
			c30: number
			c31: number
			c32: number
			c33: number
			c34: number
			c35: number
			c36: number
			c37: number
			c38: number
			c39: number
			c40: number
			c41: number
			c42: number
			c43: number
			c44: number
			c45: number
			c46: number
			c47: number
			c48: number
			c49: number
			c50: number
			c51: number
			c52: number
			c53: number
			c54: number
			c55: number
			c56: number
			c57: number
			c58: number
			c59: number
			c60: number
			c61: number
			c62: number
			c63: number
			c64: number
			c65: number
			c66: number
			c67: number
			c68: number
			c69: number
			c70: number
			c71: number
			c72: number
			c73: number
			c74: number
			c75: number
			c76: number
			c77: number
			c78: number
			c79: number
			c80: number
			c81: number
			c82: number
			c83: number
			c84: number
			c85: number
			c86: number
			c87: number
			c88: number
			c89: number
			c90: number
			c91: number
			c92: number
			c93: number
			c94: number
			c95: number
			c96: number
			c97: number
			c98: number
			c99: number
			c100: number
			c101: number
			c102: number
			c103: number
			c104: number
			c105: number
			c106: number
			c107: number
			c108: number
			c109: number
			c110: number
			c111: number
			c112: number
			c113: number
			c114: number
			c115: number
			c116: number
			c117: number
			c118: number
			c119: number
			c120: number
			c121: number
			c122: number
			c123: number
			c124: number
			c125: number
			c126: number
			c127: number
			c128: number
			c129: number
			c130: number
			c131: number
			c132: number
			c133: number
			c134: number
			c135: number
			c136: number
			c137: number
			c138: number
			c139: number
			c140: number
			c141: number
			c142: number
			c143: number
			c144: number
			c145: number
			c146: number
			c147: number
			c148: number
			c149: number
			c150: number
			c151: number
			c152: number
			c153: number
			c154: number
			c155: number
			c156: number
			c157: number
			c158: number
			c159: number
			c160: number
			c161: number
			c162: number
			c163: number
			c164: number
			c165: number
			c166: number
			c167: number
			c168: number
			c169: number
			c170: number
			c171: number
			c172: number
			c173: number
			c174: number
			c175: number
			c176: number
			c177: number
			c178: number
			c179: number
			c180: number
			c181: number
			c182: number
			c183: number
			c184: number
			c185: number
			c186: number
			c187: number
			c188: number
			c189: number
			c190: number
			c191: number
			c192: number
			c193: number
			c194: number
			c195: number
			c196: number
			c197: number
			c198: number
			c199: number
			c200: number
			c201: number
			c202: number
			c203: number
			c204: number
			c205: number
			c206: number
			c207: number
			c208: number
			c209: number
			c210: number
			c211: number
			c212: number
			c213: number
			c214: number
			c215: number
			c216: number
			c217: number
			c218: number
			c219: number
			c220: number
			c221: number
			c222: number
			c223: number
			c224: number
			c225: number
			c226: number
			c227: number
			c228: number
			c229: number
			c230: number
			c231: number
			c232: number
			c233: number
			c234: number
			c235: number
			c236: number
			c237: number
			c238: number
			c239: number
			c240: number
			c241: number
			c242: number
			c243: number
			c244: number
			c245: number
			c246: number
			c247: number
			c248: number
			c249: number
		}[]
	>(),
)

// Check LIM-1 (sqlite): WHERE of 249 AND/OR comparisons, 1,000 tokens
const _sqliteWhere = await sqliteSelect.query(
	`select a from t where a > 1 and a > 2 or a > 3 and a > 4 or a > 5 and a > 6 or a > 7 and a > 8 or a > 9 and a > 10 or a > 11 and a > 12 or a > 13 and a > 14 or a > 15 and a > 16 or a > 17 and a > 18 or a > 19 and a > 20 or a > 21 and a > 22 or a > 23 and a > 24 or a > 25 and a > 26 or a > 27 and a > 28 or a > 29 and a > 30 or a > 31 and a > 32 or a > 33 and a > 34 or a > 35 and a > 36 or a > 37 and a > 38 or a > 39 and a > 40 or a > 41 and a > 42 or a > 43 and a > 44 or a > 45 and a > 46 or a > 47 and a > 48 or a > 49 and a > 50 or a > 51 and a > 52 or a > 53 and a > 54 or a > 55 and a > 56 or a > 57 and a > 58 or a > 59 and a > 60 or a > 61 and a > 62 or a > 63 and a > 64 or a > 65 and a > 66 or a > 67 and a > 68 or a > 69 and a > 70 or a > 71 and a > 72 or a > 73 and a > 74 or a > 75 and a > 76 or a > 77 and a > 78 or a > 79 and a > 80 or a > 81 and a > 82 or a > 83 and a > 84 or a > 85 and a > 86 or a > 87 and a > 88 or a > 89 and a > 90 or a > 91 and a > 92 or a > 93 and a > 94 or a > 95 and a > 96 or a > 97 and a > 98 or a > 99 and a > 100 or a > 101 and a > 102 or a > 103 and a > 104 or a > 105 and a > 106 or a > 107 and a > 108 or a > 109 and a > 110 or a > 111 and a > 112 or a > 113 and a > 114 or a > 115 and a > 116 or a > 117 and a > 118 or a > 119 and a > 120 or a > 121 and a > 122 or a > 123 and a > 124 or a > 125 and a > 126 or a > 127 and a > 128 or a > 129 and a > 130 or a > 131 and a > 132 or a > 133 and a > 134 or a > 135 and a > 136 or a > 137 and a > 138 or a > 139 and a > 140 or a > 141 and a > 142 or a > 143 and a > 144 or a > 145 and a > 146 or a > 147 and a > 148 or a > 149 and a > 150 or a > 151 and a > 152 or a > 153 and a > 154 or a > 155 and a > 156 or a > 157 and a > 158 or a > 159 and a > 160 or a > 161 and a > 162 or a > 163 and a > 164 or a > 165 and a > 166 or a > 167 and a > 168 or a > 169 and a > 170 or a > 171 and a > 172 or a > 173 and a > 174 or a > 175 and a > 176 or a > 177 and a > 178 or a > 179 and a > 180 or a > 181 and a > 182 or a > 183 and a > 184 or a > 185 and a > 186 or a > 187 and a > 188 or a > 189 and a > 190 or a > 191 and a > 192 or a > 193 and a > 194 or a > 195 and a > 196 or a > 197 and a > 198 or a > 199 and a > 200 or a > 201 and a > 202 or a > 203 and a > 204 or a > 205 and a > 206 or a > 207 and a > 208 or a > 209 and a > 210 or a > 211 and a > 212 or a > 213 and a > 214 or a > 215 and a > 216 or a > 217 and a > 218 or a > 219 and a > 220 or a > 221 and a > 222 or a > 223 and a > 224 or a > 225 and a > 226 or a > 227 and a > 228 or a > 229 and a > 230 or a > 231 and a > 232 or a > 233 and a > 234 or a > 235 and a > 236 or a > 237 and a > 238 or a > 239 and a > 240 or a > 241 and a > 242 or a > 243 and a > 244 or a > 245 and a > 246 or a > 247 and a > 248 or a > 249`,
)
expectType<typeof _sqliteWhere>(toBe<{ a: number }[]>())

// Check LIM-1 (sqlite): 100 tables joined, 1,000 tokens
const _sqliteJoins = await sqliteJoins.query(
	`select t1.a from t1 join t2 on t2.a = t1.a join t3 on t3.a = t1.a join t4 on t4.a = t1.a join t5 on t5.a = t1.a join t6 on t6.a = t1.a join t7 on t7.a = t1.a join t8 on t8.a = t1.a join t9 on t9.a = t1.a join t10 on t10.a = t1.a join t11 on t11.a = t1.a join t12 on t12.a = t1.a join t13 on t13.a = t1.a join t14 on t14.a = t1.a join t15 on t15.a = t1.a join t16 on t16.a = t1.a join t17 on t17.a = t1.a join t18 on t18.a = t1.a join t19 on t19.a = t1.a join t20 on t20.a = t1.a join t21 on t21.a = t1.a join t22 on t22.a = t1.a join t23 on t23.a = t1.a join t24 on t24.a = t1.a join t25 on t25.a = t1.a join t26 on t26.a = t1.a join t27 on t27.a = t1.a join t28 on t28.a = t1.a join t29 on t29.a = t1.a join t30 on t30.a = t1.a join t31 on t31.a = t1.a join t32 on t32.a = t1.a join t33 on t33.a = t1.a join t34 on t34.a = t1.a join t35 on t35.a = t1.a join t36 on t36.a = t1.a join t37 on t37.a = t1.a join t38 on t38.a = t1.a join t39 on t39.a = t1.a join t40 on t40.a = t1.a join t41 on t41.a = t1.a join t42 on t42.a = t1.a join t43 on t43.a = t1.a join t44 on t44.a = t1.a join t45 on t45.a = t1.a join t46 on t46.a = t1.a join t47 on t47.a = t1.a join t48 on t48.a = t1.a join t49 on t49.a = t1.a join t50 on t50.a = t1.a join t51 on t51.a = t1.a join t52 on t52.a = t1.a join t53 on t53.a = t1.a join t54 on t54.a = t1.a join t55 on t55.a = t1.a join t56 on t56.a = t1.a join t57 on t57.a = t1.a join t58 on t58.a = t1.a join t59 on t59.a = t1.a join t60 on t60.a = t1.a join t61 on t61.a = t1.a join t62 on t62.a = t1.a join t63 on t63.a = t1.a join t64 on t64.a = t1.a join t65 on t65.a = t1.a join t66 on t66.a = t1.a join t67 on t67.a = t1.a join t68 on t68.a = t1.a join t69 on t69.a = t1.a join t70 on t70.a = t1.a join t71 on t71.a = t1.a join t72 on t72.a = t1.a join t73 on t73.a = t1.a join t74 on t74.a = t1.a join t75 on t75.a = t1.a join t76 on t76.a = t1.a join t77 on t77.a = t1.a join t78 on t78.a = t1.a join t79 on t79.a = t1.a join t80 on t80.a = t1.a join t81 on t81.a = t1.a join t82 on t82.a = t1.a join t83 on t83.a = t1.a join t84 on t84.a = t1.a join t85 on t85.a = t1.a join t86 on t86.a = t1.a join t87 on t87.a = t1.a join t88 on t88.a = t1.a join t89 on t89.a = t1.a join t90 on t90.a = t1.a join t91 on t91.a = t1.a join t92 on t92.a = t1.a join t93 on t93.a = t1.a join t94 on t94.a = t1.a join t95 on t95.a = t1.a join t96 on t96.a = t1.a join t97 on t97.a = t1.a join t98 on t98.a = t1.a join t99 on t99.a = t1.a join t100 on t100.a = t1.a limit 1 offset 1`,
)
expectType<typeof _sqliteJoins>(toBe<{ a: number }[]>())

// Check LIM-1 (sqlite): INSERT … VALUES of 165 rows with RETURNING, 1,000 tokens
const _sqliteInsert = await sqliteInsert.query(
	`insert into ins (a, b) values (1, 'x'), (2, 'x'), (3, 'x'), (4, 'x'), (5, 'x'), (6, 'x'), (7, 'x'), (8, 'x'), (9, 'x'), (10, 'x'), (11, 'x'), (12, 'x'), (13, 'x'), (14, 'x'), (15, 'x'), (16, 'x'), (17, 'x'), (18, 'x'), (19, 'x'), (20, 'x'), (21, 'x'), (22, 'x'), (23, 'x'), (24, 'x'), (25, 'x'), (26, 'x'), (27, 'x'), (28, 'x'), (29, 'x'), (30, 'x'), (31, 'x'), (32, 'x'), (33, 'x'), (34, 'x'), (35, 'x'), (36, 'x'), (37, 'x'), (38, 'x'), (39, 'x'), (40, 'x'), (41, 'x'), (42, 'x'), (43, 'x'), (44, 'x'), (45, 'x'), (46, 'x'), (47, 'x'), (48, 'x'), (49, 'x'), (50, 'x'), (51, 'x'), (52, 'x'), (53, 'x'), (54, 'x'), (55, 'x'), (56, 'x'), (57, 'x'), (58, 'x'), (59, 'x'), (60, 'x'), (61, 'x'), (62, 'x'), (63, 'x'), (64, 'x'), (65, 'x'), (66, 'x'), (67, 'x'), (68, 'x'), (69, 'x'), (70, 'x'), (71, 'x'), (72, 'x'), (73, 'x'), (74, 'x'), (75, 'x'), (76, 'x'), (77, 'x'), (78, 'x'), (79, 'x'), (80, 'x'), (81, 'x'), (82, 'x'), (83, 'x'), (84, 'x'), (85, 'x'), (86, 'x'), (87, 'x'), (88, 'x'), (89, 'x'), (90, 'x'), (91, 'x'), (92, 'x'), (93, 'x'), (94, 'x'), (95, 'x'), (96, 'x'), (97, 'x'), (98, 'x'), (99, 'x'), (100, 'x'), (101, 'x'), (102, 'x'), (103, 'x'), (104, 'x'), (105, 'x'), (106, 'x'), (107, 'x'), (108, 'x'), (109, 'x'), (110, 'x'), (111, 'x'), (112, 'x'), (113, 'x'), (114, 'x'), (115, 'x'), (116, 'x'), (117, 'x'), (118, 'x'), (119, 'x'), (120, 'x'), (121, 'x'), (122, 'x'), (123, 'x'), (124, 'x'), (125, 'x'), (126, 'x'), (127, 'x'), (128, 'x'), (129, 'x'), (130, 'x'), (131, 'x'), (132, 'x'), (133, 'x'), (134, 'x'), (135, 'x'), (136, 'x'), (137, 'x'), (138, 'x'), (139, 'x'), (140, 'x'), (141, 'x'), (142, 'x'), (143, 'x'), (144, 'x'), (145, 'x'), (146, 'x'), (147, 'x'), (148, 'x'), (149, 'x'), (150, 'x'), (151, 'x'), (152, 'x'), (153, 'x'), (154, 'x'), (155, 'x'), (156, 'x'), (157, 'x'), (158, 'x'), (159, 'x'), (160, 'x'), (161, 'x'), (162, 'x'), (163, 'x'), (164, 'x'), (165, 'x') returning a`,
)
expectType<typeof _sqliteInsert>(toBe<{ a: number }[]>())
