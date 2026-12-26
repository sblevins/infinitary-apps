# Where a project's crew commands run

- A project has `runsIn`: null for a working copy, or the container runtime (`docker`, `podman`, `container`) that holds a container for each task.
- `inf:repos:configure` takes `runsIn`; an older home refuses the field, so a window draws the row only for a project whose view carries it.
- `inf:session:open` takes `runsIn`: the computer opens the task's container before its conversation, or refuses the open.
- The home never sends such a task to a computer without this change, and says that computer must be updated.
- A computer's sign-ins report and its placement facts may carry `containerRuntimes`, what each runtime there says of itself; absent means unknown.
