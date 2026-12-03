-- The old board's tables and functions this checked were dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object('bucket',exists(select 1 from storage.buckets where id='creatives'));
