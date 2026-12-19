// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { compareBackupDrives } from '../electron/backup-drives'

const io = vi.hoisted(() => ({ stat: vi.fn(), readFile: vi.fn(), realpath: vi.fn(), readdir: vi.fn() }))
vi.mock('node:fs/promises', () => io)

const nvme = '/sys/devices/pci0000:00/nvme/nvme0/nvme0n1'
const usb = '/sys/devices/pci0000:00/usb1/block/sdb'
const mapped = '/sys/devices/virtual/block/dm-0'
const partition = nvme + '/nvme0n1p1'
function platform(value: string) {
  vi.stubGlobal('process', Object.create(process, { platform: { value } }))
}
function volumes(a: bigint, b: bigint) {
  for (const dev of [a, b]) io.stat.mockResolvedValueOnce({ dev, isDirectory: () => true })
}
const compare = () => compareBackupDrives('/biblioteca', '/backup')

beforeEach(() => {
  platform('linux')
  io.readFile.mockImplementation(async (file: string) =>
    'DEVNAME=device\nDEVTYPE=' + ([nvme, usb, mapped].some(disk => file === disk + '/uevent') ? 'disk' : 'partition') + '\n')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('reconhece o mesmo volume sem consultar os dispositivos físicos', async () => {
  volumes(0x10301n, 0x10301n)
  expect(await compare()).toBe('same-volume')
  expect(io.realpath).not.toHaveBeenCalled()
})

it('distingue partições do mesmo SSD e decodifica números de dispositivo acima de 255', async () => {
  volumes(0x10301n, 0x110302n)
  io.realpath.mockResolvedValueOnce(partition).mockResolvedValueOnce(nvme + '/nvme0n1p2')
  expect(await compare()).toBe('same-disk')
  expect(io.realpath.mock.calls).toEqual([['/sys/dev/block/259:1'], ['/sys/dev/block/259:258']])
})

it('compara também o disco inteiro com uma partição dele', async () => {
  volumes(0x10300n, 0x10301n)
  io.realpath.mockResolvedValueOnce(nvme).mockResolvedValueOnce(partition)
  expect(await compare()).toBe('same-disk')
})

it('distingue discos conhecidos', async () => {
  volumes(0x10301n, 0x811n)
  io.realpath.mockResolvedValueOnce(partition).mockResolvedValueOnce(usb + '/sdb1')
  expect(await compare()).toBe('different')
})

it('segue um volume mapeado sobre uma única partição', async () => {
  volumes(0xfd00n, 0x10300n)
  io.realpath.mockResolvedValueOnce(mapped).mockResolvedValueOnce(nvme).mockResolvedValueOnce(partition)
  io.readdir.mockResolvedValueOnce(['nvme0n1p1'])
  expect(await compare()).toBe('same-disk')
})

it('não pressupõe discos independentes em volumes compostos ou sem topologia conhecida', async () => {
  for (const backing of [[], ['sda1', 'sdb1']]) {
    volumes(0xfd00n, 0x10300n)
    io.realpath.mockResolvedValueOnce(mapped).mockResolvedValueOnce(nvme)
    io.readdir.mockResolvedValueOnce(backing)
    expect(await compare()).toBe('unknown')
  }
})

it('tolera pasta desconectada, identificador ausente e acesso negado ao sysfs', async () => {
  io.stat.mockRejectedValueOnce(Error('ENOENT'))
  expect(await compare()).toBe('unknown')
  volumes(0n, 0n)
  expect(await compare()).toBe('unknown')
  volumes(0x10301n, 0x811n)
  io.realpath.mockRejectedValue(Error('EACCES'))
  expect(await compare()).toBe('unknown')
})

it('no Windows confirma a raiz resolvida e o número de série do volume', async () => {
  platform('win32')
  volumes(42n, 42n)
  io.realpath.mockResolvedValueOnce('C:\\Notas').mockResolvedValueOnce('c:\\Cópias')
  expect(await compare()).toBe('same-volume')
  volumes(42n, 42n)
  io.realpath.mockResolvedValueOnce('C:\\Notas').mockResolvedValueOnce('D:\\Cópias')
  expect(await compare()).toBe('unknown')
  volumes(42n, 64n)
  expect(await compare()).toBe('unknown')
  expect(io.readFile).not.toHaveBeenCalled()
})
