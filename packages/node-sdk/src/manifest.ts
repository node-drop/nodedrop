export interface Manifest {
  name: string
  version: string
  description: string
  main: string
  author?: string
  keywords?: string[]
  nodes: string[]
  credentials: string[]
  oauthProviders: string[]
}

/** Normalize legacy top-level fields, keeping the runtime manifest declarative. */
export function parseManifest(raw: unknown): Manifest {
  if (!raw || typeof raw !== "object") throw Error("Expected a package manifest")
  const pkg = raw as Record<string, unknown>
  const config = (pkg.nodeDrop ?? pkg) as Record<string, unknown>
  const field = (name: string) => {
    const value = pkg[name]
    if (typeof value !== "string" || !value.trim()) throw Error("Missing package " + name)
    return value
  }
  const paths = (name: string): string[] => {
    const list = config[name] ?? pkg[name] ?? []
    if (!Array.isArray(list) || list.some(item => typeof item !== "string" ||
      !/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*\.[cm]?[jt]s$/.test(item) ||
      item.split("/").some(part => !part || part === "." || part === ".."))) throw Error("Invalid " + name)
    if (new Set(list).size !== list.length) throw Error("Duplicate " + name)
    return list
  }
  const nodes = paths("nodes")
  if (!nodes.length) throw Error("Package must define at least one node")
  const version = field("version")
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw Error("Invalid package version")
  const main = field("main")
  if (!/^[\w-][\w./-]*\.[cm]?[jt]s$/.test(main) || main.includes("..")) throw Error("Invalid package main")
  return {
    name: field("name"), version, main, nodes, credentials: paths("credentials"),
    oauthProviders: paths("oauthProviders"), description: String(pkg.description ?? ""),
    author: typeof pkg.author === "string" ? pkg.author : undefined,
    keywords: Array.isArray(pkg.keywords) ? pkg.keywords.filter(k => typeof k === "string") : []
  }
}
