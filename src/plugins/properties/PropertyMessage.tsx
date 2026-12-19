// Insert the name as text, even if it contains template syntax.
export function PropertyMessage({ message, name }: { message: string; name: string }) {
  const [before, after] = message.split('{0}')
  return <>{before}<strong>{name}</strong>{after}</>
}
