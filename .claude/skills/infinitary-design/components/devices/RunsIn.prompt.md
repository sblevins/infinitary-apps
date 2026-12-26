Whether a project's crew runs its commands in a working copy or in a local container.

**Runs in** stands right under Runs on (`RunsOn.prompt.md`) in the Tasks group of a project's page in Settings → Projects.
Runs on names the computer; Runs in names the place on that computer.
The personal workspace has no such row.

The title "Runs in", the description "Where its crewmates run their commands.
In a container, commands reach the network and the task’s own copy and folders, not the computer’s other files.
The container app must be installed and running on each computer that runs its tasks, or they do not start.
Tasks already started keep what they have.", and one native select, the same as Runs on.
It lists "Working copy", the default, then the group "Local container" with "Docker", "Podman" and "Apple container".
A value this build does not know stays shown as a disabled option, never as a working copy.

The select does not say which container apps are installed: a project can run on several computers, and each start checks its own.
A start that finds none says which app, on which computer, and what to do.

Collapsed, a project in a container adds "commands in Docker" after its other words.
A working copy adds nothing.

Never sandbox, secure or isolated: the row says what commands reach, and promises no more.
