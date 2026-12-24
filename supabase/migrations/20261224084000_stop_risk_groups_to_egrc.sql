-- eGRC's asset groups are made by the GRC team in eGRC (user, Dec 24 05:54): the Assets platform no longer sends risk groups.
-- Applied live as stop_risk_groups_to_egrc: trigger to_egrc on ops.risk_groups dropped; outbox.on_asset sends the asset
-- (and a leaver's holdings) only; outbox.push_all_master sends units, sites, assets and leaver holdings.
-- ops.risk_groups and its 8 seeded rows are kept until the user decides; the Risk groups tab is hidden in the app.
drop trigger if exists to_egrc on ops.risk_groups;
