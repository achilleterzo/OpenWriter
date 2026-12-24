# Check what comes from outside

## Rules

- Validate at each border: what people type, requests, answers of other services,
  files, messages, links, what is read back from storage. Inside, types are true.
- One module reads the environment and the settings. It says which are required and
  where, and with one missing or wrong the software does not start, and says why.
- Secrets never go in the repository, in logs, in messages of error or in code
  sent to browsers and devices.
- Who may do what is checked on the server for every action, next to the use case;
  hiding a button is not a check.
- Calls outside have a time limit, a policy for trying again and a known behaviour
  when they fail.
- Errors tell people what to do, and logs why it happened, with no personal data.

## Done when

- There are tests with input that is wrong, missing, too large and not allowed.
