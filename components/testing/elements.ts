import { isValidElement, type ReactElement, type ReactNode } from 'react'

/** Every element of a rendered tree, components not expanded. */
export function elements(
  node: ReactNode
): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement<Record<string, unknown>>(node)) return []
  return [node, ...elements(node.props.children as ReactNode)]
}
