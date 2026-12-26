# Contributing

Thanks for taking a look at `dsh-account-balance`.

## Before opening a pull request

1. Keep the plugin dependency-free and plain JavaScript (native ESM, no build step).
2. Do not add network calls, credential handling, telemetry, or access to other plugins' storage/DOM.
3. Preserve the accounting behavior: only the official topped-up balance is shown; unavailable values never become `0`; amounts are never rounded upward; the refresh interval remains an integer from 1 to 1440 minutes.
4. Run:

   ```sh
   node --check client.js
   npm test
   ```

5. For UI or timer changes, also verify in a real DSH Desktop window: the sidebar row, opening the detail page, invalid input, saving an interval, waiting for a scheduled refresh with no user action, and reopening to confirm persistence.
6. Update `README.md` and `README.zh-CN.md` if user-visible behavior, compatibility, or setup changes.

## License of contributions

By submitting a contribution you confirm that you have the right to license it and agree that it is provided under the repository's [MITNC-1.0 License](LICENSE), without additional terms. Do not copy in code or assets that cannot be distributed under that license.

Please open an issue before a large refactor so the direction can be agreed first. Be respectful and keep discussions on-topic.
