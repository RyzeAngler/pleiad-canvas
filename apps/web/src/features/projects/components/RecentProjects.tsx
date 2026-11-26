import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CaretLeft, CaretRight, FolderSimple, MagnifyingGlass } from "@phosphor-icons/react";
import { read, type Project, type Snapshot } from "../../../shared/api/index";
import { contentUrl } from "../../assets/api";
import {
  paginateProjects,
  projectDate,
  RECENT_PAGE_SIZE,
  sortProjects,
  visiblePageNumbers,
} from "../model/catalog";
import { CHANNEL_LABELS } from "../../project-setup/model/setup";
import "./projects.css";

export function RecentProjects({ projects, loaded }: { projects: Project[]; loaded: boolean }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [channels, setChannels] = useState<Record<string, string[]>>({});
  const fetchedIds = useRef(new Set<string>());

  const filtered = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase();
    return sortProjects(projects).filter(
      (project) =>
        !project.archived_at &&
        (!keyword || project.title.toLocaleLowerCase().includes(keyword)),
    );
  }, [projects, search]);

  const pagination = useMemo(
    () => paginateProjects(filtered, page, RECENT_PAGE_SIZE),
    [filtered, page],
  );
  const pageItems = pagination.items;
  const pageSignature = pageItems.map((project) => project.project_id).join(",");

  useEffect(() => {
    const toFetch = pageItems.filter((project) => !fetchedIds.current.has(project.project_id));
    if (!toFetch.length) return;
    const controller = new AbortController();
    void Promise.all(
      toFetch.map(async (project) => {
        try {
          const snapshot = await read<Snapshot>(
            `/projects/${project.project_id}/snapshot`,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          fetchedIds.current.add(project.project_id);
          const reference = snapshot.asset_versions.find(
            (item) => item.role === "normalized_reference",
          );
          if (reference) {
            setCovers((current) => ({
              ...current,
              [project.project_id]: reference.asset_version_id,
            }));
          }
          const defaultChannels = snapshot.project_setup?.default_channels ?? [];
          if (defaultChannels.length > 0) {
            const labels = defaultChannels.map((channel) =>
              Object.hasOwn(CHANNEL_LABELS, channel)
                ? CHANNEL_LABELS[channel as keyof typeof CHANNEL_LABELS]
                : channel,
            );
            setChannels((current) => ({ ...current, [project.project_id]: labels }));
          }
        } catch {
          return;
        }
      }),
    );
    return () => controller.abort();
  }, [pageSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!projects.length && loaded) return null;

  const pageNumbers = visiblePageNumbers(pagination.page, pagination.totalPages);

  return (
    <section className="launchpad-recent" aria-label="最近项目">
      <div className="launchpad-recent-heading">
        <div className="launchpad-recent-title">
          <h2>最近项目</h2>
          {loaded && pagination.total > 0 && (
            <span className="catalog-total">共 {pagination.total} 项</span>
          )}
        </div>
        <label className="catalog-search">
          <MagnifyingGlass size={15} aria-hidden="true" />
          <input
            aria-label="搜索项目"
            placeholder="搜索项目"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      {!loaded ? (
        <p role="status">正在读取项目…</p>
      ) : pageItems.length ? (
        <>
          <div className="catalog-grid">
            {pageItems.map((project) => (
              <Link
                className="catalog-card"
                to={`/projects/${project.project_id}`}
                key={project.project_id}
              >
                <div className="catalog-cover">
                  {covers[project.project_id] ? (
                    <img
                      src={contentUrl(project.project_id, covers[project.project_id])}
                      alt={project.title}
                    />
                  ) : (
                    <FolderSimple size={34} weight="duotone" />
                  )}
                  <small>{projectDate(project)}</small>
                </div>
                <div className="catalog-card-body">
                  <strong>{project.title}</strong>
                  {channels[project.project_id]?.length ? (
                    <div className="catalog-tags">
                      {channels[project.project_id].slice(0, 3).map((tag) => (
                        <span key={tag}>{tag}</span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
          {pagination.totalPages > 1 && (
            <nav className="catalog-pagination" aria-label="最近项目分页">
              <span className="catalog-pagination-meta">
                第 {pagination.page} / {pagination.totalPages} 页
              </span>
              <div className="catalog-pagination-controls">
                <button
                  type="button"
                  className="catalog-page-btn"
                  aria-label="上一页"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage(pagination.page - 1)}
                >
                  <CaretLeft size={14} aria-hidden="true" />
                  <span>上一页</span>
                </button>
                {pageNumbers.map((entry, index) =>
                  entry === "ellipsis" ? (
                    <span className="catalog-page-ellipsis" key={`ellipsis-${index}`} aria-hidden="true">
                      …
                    </span>
                  ) : (
                    <button
                      type="button"
                      key={entry}
                      className={`catalog-page-num${entry === pagination.page ? " is-current" : ""}`}
                      aria-label={`第 ${entry} 页`}
                      aria-current={entry === pagination.page ? "page" : undefined}
                      onClick={() => setPage(entry)}
                    >
                      {entry}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  className="catalog-page-btn"
                  aria-label="下一页"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage(pagination.page + 1)}
                >
                  <span>下一页</span>
                  <CaretRight size={14} aria-hidden="true" />
                </button>
              </div>
            </nav>
          )}
        </>
      ) : (
        <p className="catalog-empty">没有找到项目</p>
      )}
    </section>
  );
}
