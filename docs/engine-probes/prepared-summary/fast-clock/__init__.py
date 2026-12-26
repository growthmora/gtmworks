"""The probe's own plugin, never an install's: it makes the times Hermes fixes in its code for a compaction sixty times
shorter, as growing.sh makes the ones in the configuration, so an hour of waits is measured in a minute.
It changes no rule of the compaction, only the clock it runs on."""

FASTER = 60


def register(ctx):
    from agent import auxiliary_client, context_compressor, prepared_compaction

    auxiliary_client._COMPRESSION_TIMEOUT_FLOOR_SECONDS /= FASTER
    auxiliary_client._AUX_STREAM_CEILING_FLOOR_SECONDS /= FASTER
    context_compressor._TIMEOUT_COOLDOWN_LADDER = tuple(
        seconds / FASTER for seconds in context_compressor._TIMEOUT_COOLDOWN_LADDER)
    prepared_compaction._FAILED_PASS_BACKOFF_SECONDS /= FASTER
    prepared_compaction._WAIT_POLL_SECONDS /= FASTER
