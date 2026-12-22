# Source from a disposable shell at the repository root. See docs/ANDROID.md.
# Pass only the IDs returned by this run's loopback-only Docker containers.
m4_disposable() {
  test -d "${m4_files:-}" || return 1
  test "${#m4_pg}" = 64 && test "${#m4_redis}" = 64 || return 1
  docker port "$m4_pg" 5432/tcp | grep -qx '127.0.0.1:54339' || return 1
  docker port "$m4_redis" 6379/tcp | grep -qx '127.0.0.1:63809' || return 1
  STORAGE_LOCAL_DIR="$m4_files" node --env-file=.env --input-type=module -e '
    import { spawnSync } from "node:child_process"
    for (const key of ["DATABASE_URL","DATABASE_ADMIN_URL","DATABASE_MIGRATE_URL","SHADOW_DATABASE_URL"]) {
      const url = new URL(process.env[key])
      const db = key === "SHADOW_DATABASE_URL" ? "/driving_school_shadow" : "/driving_school"
      if (url.pathname !== db || !["localhost","127.0.0.1","[::1]"].includes(url.hostname))
        throw Error("Expected local development URL for " + key)
      url.hostname = "127.0.0.1"
      url.port = "54339"
      url.search = ""
      process.env[key] = url.href
    }
    Object.assign(process.env, { NODE_ENV:"development", REDIS_URL:"redis://127.0.0.1:63809",
      PUSH_DRIVER:"fake", WHATSAPP_DRIVER:"fake", STORAGE_DRIVER:"local",
      API_PORT:"4104", APP_URL:"http://localhost:8084", EXPO_PUBLIC_API_URL:"http://localhost:4104" })
    process.exit(spawnSync("pnpm", process.argv.slice(1), {stdio:"inherit"}).status ?? 1)
  ' -- "$@"
}
