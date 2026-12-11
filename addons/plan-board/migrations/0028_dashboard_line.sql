-- #2452: a Dashboard tile's chart may be a line graph beside the bar graph and the pie chart (spec #2350). The tiles stay
-- one jsonb array, each `{id, data, chart}` (0023_dashboard.sql), so no column changes: the table now refuses, in the
-- database as store/dashboard.mjs does, a tile whose chart is none of the strings bar, pie and line (`type()` keeps a
-- chart held in an array from passing: jsonpath's lax mode reads `["bar"]` as `"bar"`). The table's policy is unchanged:
-- the forced own_company policy of 0023_dashboard.sql still scopes every row to its Company.
alter table plan_board.dashboards add constraint dashboards_tile_charts check (
 jsonb_array_length(tiles)=jsonb_array_length(jsonb_path_query_array(tiles,'$[*] ? (@.chart.type()=="string" && (@.chart=="bar" || @.chart=="pie" || @.chart=="line"))')));
comment on table plan_board.dashboards is 'A Plan board''s Dashboard tiles, in the order its people put them, each counting the board''s cards by list, due date, member or label as a bar graph, a pie chart or a line graph (#1388, #2452).';
