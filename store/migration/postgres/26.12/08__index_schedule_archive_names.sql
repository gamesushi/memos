CREATE INDEX idx_archive_credit_search ON schedule_archive_credit(SUBSTR(search_name,1,96));
