# Dịch vụ tìm đường đi bộ (OSRM), dữ liệu OpenStreetMap khu vực TP.HCM. Chỉ backend gọi được.
# Làm mới dữ liệu: bash data/etl/fetch_walk_osm.sh
FROM ghcr.io/project-osrm/osrm-backend:v6.0.0@sha256:729461bcc9ae9e6aafa92c0f93db9b060a32e85d5e72092c01ae4a4a9f1eb564 AS build
WORKDIR /data
COPY data/processed/walk_hcm.osm.pbf walk.osm.pbf
RUN osrm-extract -p /opt/foot.lua walk.osm.pbf && osrm-contract walk.osrm
# Bỏ các file chỉ dùng lúc dựng; osrm-extract đặt quyền chỉ root đọc được fileIndex
RUN rm walk.osm.pbf walk.osrm.ebg walk.osrm.enw walk.osrm.cnbg walk.osrm.cnbg_to_ebg walk.osrm.restrictions && chmod a+r /data/*

FROM ghcr.io/project-osrm/osrm-backend:v6.0.0@sha256:729461bcc9ae9e6aafa92c0f93db9b060a32e85d5e72092c01ae4a4a9f1eb564
WORKDIR /data
COPY --from=build /data /data
USER nobody
EXPOSE 5000
# --verbosity ERROR: không ghi tọa độ của khách ra log
CMD ["osrm-routed", "--algorithm", "ch", "--mmap", "--threads", "2", "--verbosity", "ERROR", "/data/walk.osrm"]
