import type { DynamicModule, FactoryProvider, ModuleMetadata, Provider } from "@nestjs/common"
import { Inject, Module } from "@nestjs/common"

const DEFAULT_DBTYPER_ID = Symbol()

export function InjectDbtyper(id: string | symbol = DEFAULT_DBTYPER_ID): ParameterDecorator {
	return Inject(id)
}

// `never[]` parameters: any database's own `query` / `stream` signature is assignable (#347: no `any`).
type DbtyperDatabase = {
	query: (...args: never[]) => Promise<unknown>
	stream: (...args: never[]) => Promise<AsyncIterable<unknown>>
}

type DbtyperModuleAsyncOptions = {
	id?: string | symbol
	imports?: ModuleMetadata["imports"]
	inject?: FactoryProvider["inject"]
	/** Called by Nest with the values of `inject`, in order. */
	useFactory: (...args: never[]) => DbtyperDatabase | Promise<DbtyperDatabase>
}

@Module({})
export class DbtyperModule {
	static forRoot(
		config: DbtyperDatabase | Promise<DbtyperDatabase>,
		id: string | symbol = DEFAULT_DBTYPER_ID,
	): DynamicModule {
		const databaseProvider: Provider = {
			provide: id,
			useFactory: async () => await Promise.resolve(config),
		}
		return DbtyperModule.withProviders(id, databaseProvider, undefined)
	}

	static forRootAsync(options: DbtyperModuleAsyncOptions): DynamicModule {
		const id = options.id ?? DEFAULT_DBTYPER_ID
		const databaseProvider: Provider = {
			provide: id,
			useFactory: options.useFactory,
			inject: options.inject ?? [],
		}
		return DbtyperModule.withProviders(id, databaseProvider, options.imports)
	}

	private static withProviders(
		token: string | symbol,
		databaseProvider: Provider,
		imports: ModuleMetadata["imports"] | undefined,
	): DynamicModule {
		return {
			module: DbtyperModule,
			global: true,
			imports: imports ?? [],
			providers: [databaseProvider],
			exports: [token],
		}
	}
}
