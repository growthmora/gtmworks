#!/command/with-contenv sh
# Each Agent's own config.yaml taken to the schema of the pinned Engine when the Engine starts. Hermes's image migrates
# only the root one then (docker/stage2-hook.sh), while `hermes update` migrates every profile too
# (hermes_cli/update_cmd_config.py _migrate_sibling_profile_configs), and an update of gtmworks is a new image: without
# this an Agent's settings stay at the schema of the day it was made and miss what a migration does for a home that exists
# (v1.1.0's keeps chained voice chat for one that never picked, where its new default may start a live voice model).
# The migrator is the image's own, with its backups, run for each profile whose stamp is not the root one's. A profile it
# cannot migrate is said and left as it is: the Engine starts.
root=$(sed -n 's/^_config_version:[[:space:]]*//p' /opt/data/config.yaml 2> /dev/null)
for config in /opt/data/profiles/*/config.yaml; do
  [ -f "$config" ] || continue
  [ -z "$root" ] || [ "$(sed -n 's/^_config_version:[[:space:]]*//p' "$config")" != "$root" ] || continue
  /command/s6-setuidgid hermes /usr/bin/env HERMES_HOME="${config%/config.yaml}" /opt/hermes/.venv/bin/python /opt/hermes/scripts/docker_config_migrate.py \
    || echo "gtmworks: the settings in $config were not migrated, so the Engine starts with them as they are." >&2
done
