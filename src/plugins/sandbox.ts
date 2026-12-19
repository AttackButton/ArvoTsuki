import variant from '@jitl/quickjs-singlefile-mjs-release-sync'
import { newQuickJSWASMModuleFromVariant, Scope } from 'quickjs-emscripten-core'

// Only JSON strings cross the VM boundary. Capture the codecs before executing
// the script and keep note content out of its source, even for malformed scripts.
const invoke = `
  ((parse, stringify) => (run, input) => {
    const result = run(parse(input))
    if (typeof result?.then === 'function') return
    const json = stringify(result)
    return json?.length > 262144 ? false : json
  })(JSON.parse, JSON.stringify)
`

export async function evaluatePlugin(source: string, payload: string): Promise<string> {
  const engine = await newQuickJSWASMModuleFromVariant(variant)
  return Scope.withScope(scope => {
    const deadline = performance.now() + 500
    const expired = () => performance.now() >= deadline
    const runtime = scope.manage(engine.newRuntime({
      memoryLimitBytes: 16 * 1024 * 1024,
      maxStackSizeBytes: 512 * 1024,
      interruptHandler: expired,
    }))
    // No module loader, injected host functions, or event loop.
    const vm = scope.manage(runtime.newContext())
    const bridge = scope.manage(vm.evalCode(invoke).unwrap())
    const input = scope.manage(vm.newString(payload))
    const entry = scope.manage(vm.evalCode(source + '\n;typeof run === "function" ? run : undefined',
      'main.js', { type: 'global', strict: true }))
    if (expired()) throw Error('O plugin excedeu o tempo limite.')
    // Never unwrap guest exceptions into the host, even when they look like Errors.
    if (entry.error) throw Error('Não foi possível carregar main.js. Verifique a sintaxe e a inicialização do plugin.')
    if (vm.typeof(entry.value) !== 'function') throw Error('O arquivo main.js deve declarar a função run(input).')
    const result = scope.manage(vm.callFunction(bridge, vm.undefined, entry.value, input))
    if (expired()) throw Error('O plugin excedeu o tempo limite.')
    if (result.error) throw Error('O plugin falhou ao executar o comando. Verifique o código e o limite de memória.')
    if (vm.typeof(result.value) === 'boolean') throw Error('O resultado do plugin é muito grande.')
    if (vm.typeof(result.value) !== 'string') throw Error('A função run precisa retornar um resultado JSON síncrono.')
    return vm.getString(result.value)
  })
}
