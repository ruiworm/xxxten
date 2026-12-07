/**
 * ProjectCard Component
 *
 * Grid 视图下的项目卡片组件。
 */

import { Box, Card, Flex, Text, IconButton, Tooltip } from "@radix-ui/themes";
import { Edit2, Trash2, BookOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import type { Project } from "@/lib/project.types";
import { formatRelativeTime } from "@/lib/time-utils";

import "./project-card.css";

interface ProjectCardProps {
  project: Project;
  onEdit: (project: Project) => void;
  onDelete: (project: Project) => void;
}

export function ProjectCard({ project, onEdit, onDelete }: ProjectCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const handleClick = () => {
    navigate(`/projects/${project.id}`);
  };

  return (
    <Card
      size="2"
      variant="ghost"
      className="project-card"
      style={{
        cursor: "pointer",
        overflow: "hidden",
        padding: "8px 8px 10px",
        borderRadius: "var(--app-radius-card)",
      }}
      onClick={handleClick}
    >
      {/* 封面图 */}
      <Box
        style={{
          width: "100%",
          aspectRatio: "2 / 3",
          overflow: "hidden",
          background: project.coverUrl
            ? "transparent"
            : "linear-gradient(158deg, var(--gray-a2) 0%, var(--gray-a4) 100%)",
          borderRadius: "6px",
          marginBottom: "10px",
          boxShadow: "inset 0 0 0 1px var(--gray-a4), 0 1px 2px rgb(60 45 25 / 8%)",
        }}
      >
        {project.coverUrl ? (
          <img
            src={project.coverUrl}
            alt={project.title}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
        ) : (
          <Flex
            align="center"
            justify="center"
            style={{ height: "100%" }}
          >
            <BookOpen
              size={40}
              strokeWidth={1.2}
              style={{ color: "var(--gray-a8)" }}
            />
          </Flex>
        )}
      </Box>

      {/* 项目信息 */}
      <Box>
        <Text
          size="3"
          weight="bold"
          style={{
            display: "block",
            fontFamily: "var(--display-font-family)",
            letterSpacing: "0.01em",
            lineHeight: 1.45,
          }}
          truncate
        >
          {project.title}
        </Text>

        <Flex
          gap="2"
          align="center"
          mt="1"
        >
          <Text
            size="1"
            style={{
              color: "var(--theme-muted-foreground)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {project.wordCount.toLocaleString()} {t("projects.words")}
          </Text>
          <Text
            size="1"
            style={{ color: "var(--gray-a7)" }}
          >
            ·
          </Text>
          <Text
            size="1"
            style={{
              color: "var(--theme-muted-foreground)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {project.chapterCount} {t("projects.chapters")}
          </Text>
        </Flex>

        <Flex
          justify="between"
          align="center"
          mt="2"
          pt="2"
          style={{ borderTop: "1px solid var(--theme-border-subtle)" }}
        >
          <Text
            size="1"
            style={{ color: "var(--gray-a9)" }}
          >
            {formatRelativeTime(project.updatedAt)}
          </Text>
          <Flex
            gap="1"
            ml="2"
            style={{ opacity: 0.72 }}
          >
            <Tooltip content={t("common.edit")}>
              <IconButton
                size="1"
                variant="ghost"
                color="gray"
                highContrast
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(project);
                }}
              >
                <Edit2 size={13} />
              </IconButton>
            </Tooltip>
            <Tooltip content={t("common.delete")}>
              <IconButton
                size="1"
                variant="ghost"
                color="gray"
                className="project-card-delete"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(project);
                }}
              >
                <Trash2 size={13} />
              </IconButton>
            </Tooltip>
          </Flex>
        </Flex>
      </Box>
    </Card>
  );
}
