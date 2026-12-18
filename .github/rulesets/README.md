# Rulesets

`master.json` protects `master`: changes arrive through a pull request, the CI `check` job must pass on a branch that is up to date with `master`, and force pushes and deletion are blocked. Repository admins can bypass it, for example for docs-only commits.

Up to date matters because a merge doesn't run the suites again. The PR's `check` run tested the exact tree that lands, and `deploy.yml` deploys staging without a second run. When `master` has moved on, GitHub asks for **Update branch** first, which reruns `check`. A push that no passing PR run covers, such as an admin bypass, makes `deploy.yml` run `ci.yml` before it deploys.

The required check is the `check` job in `.github/workflows/ci.yml`, and the `tested` job in `.github/workflows/deploy.yml` looks it up by name. Rename all three together.

Apply it once the `check` job has run at least once, so GitHub knows the check name:

```bash
gh api --method POST repos/sparklanguages/ping/rulesets --input .github/rulesets/master.json
```

To update it later, find its id and send the file again:

```bash
gh api repos/sparklanguages/ping/rulesets --jq '.[] | select(.name == "master") | .id'
```

```bash
gh api --method PUT repos/sparklanguages/ping/rulesets/<id> --input .github/rulesets/master.json
```
