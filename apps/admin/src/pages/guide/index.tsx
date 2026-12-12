/**
 * 操作指南（帮助页）· /guide
 *
 * 角色差异化：**内容归属 = 精确匹配**（章节/块的 roles），**页面准入 = 超集语义**，
 * 两套判定分处 model.ts 的 isVisible / selectLinks，此处只负责渲染。
 *
 * 零业务请求：内容为前端静态常量，不调任何业务接口、不引任何轮询。
 */

import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Anchor,
  Button,
  Card,
  Col,
  Collapse,
  Empty,
  Row,
  Space,
  Steps,
  Tag,
  Typography,
} from 'antd';

import { useAuthStore } from '../../stores/auth';
import { GUIDE_CHAPTERS, GUIDE_CONTENT_VERSION } from './content';
import { buildToc, isVisible, resolveRole, selectLinks } from './model';
import type { GuideBlock, GuideChapter } from './types';

const { Title, Paragraph, Text } = Typography;

const ROLE_LABEL: Readonly<Record<string, string>> = {
  ADMIN: '管理员',
  SUPERVISOR: '主管',
  SALES: '销售',
};

/** 按 kind 分组取块（同 kind 可能有多块 —— §12.4.3 要求按角色拆块）。 */
function blocksOfKind(chapter: GuideChapter, kind: GuideBlock['kind']): GuideBlock[] {
  return chapter.blocks.filter((block) => block.kind === kind);
}

export function GuidePage(): JSX.Element {
  const navigate = useNavigate();
  const storeRole = useAuthStore((state) => state.role);
  const accessToken = useAuthStore((state) => state.accessToken);

  const { role, dataScope } = useMemo(
    () => resolveRole(storeRole, accessToken),
    [storeRole, accessToken],
  );

  const visibleChapters = useMemo(
    () => GUIDE_CHAPTERS.filter((chapter) => isVisible(chapter.roles, role)),
    [role],
  );
  const toc = useMemo(() => buildToc(GUIDE_CHAPTERS, role), [role]);

  const roleLabel = role === null ? '未识别' : (ROLE_LABEL[role] ?? role);

  return (
    <Row gutter={[12, 12]}>
      <Col xs={24} md={7}>
        <Card size="small" title="目录">
          {toc.length === 0 ? (
            <Empty description="暂无可显示的章节" />
          ) : (
            <Anchor
              items={toc.map((item) => ({ key: item.id, href: `#${item.id}`, title: item.title }))}
            />
          )}
        </Card>
      </Col>

      <Col xs={24} md={17}>
        <Card
          size="small"
          title={
            <Space wrap>
              <Title level={5} style={{ margin: 0 }}>
                操作指南
              </Title>
              <Tag color="blue">{roleLabel}</Tag>
              {dataScope !== null && <Tag color="gold">{dataScope}</Tag>}
              <Text type="secondary">可见章节 {visibleChapters.length}</Text>
              <Text type="secondary">内容版本 v{GUIDE_CONTENT_VERSION}</Text>
            </Space>
          }
        >
          {role === null && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 12 }}
              message="未能识别当前角色，仅显示通用章节。"
              description="若你已登录，请刷新页面重试；仍异常请联系管理员重新登录。"
            />
          )}

          {visibleChapters.length === 0 ? (
            <Empty description="暂无可显示的内容" />
          ) : (
            <Collapse
              defaultActiveKey={visibleChapters.length === 0 ? [] : [visibleChapters[0]?.id ?? '']}
              items={visibleChapters.map((chapter) => ({
                key: chapter.id,
                label: (
                  <Space wrap>
                    <Text strong>{chapter.title}</Text>
                    <Text type="secondary">{chapter.id}</Text>
                  </Space>
                ),
                extra: (
                  <Space>
                    {selectLinks(chapter, role).map((path) => (
                      <Button
                        key={path}
                        size="small"
                        type="link"
                        onClick={(): void => {
                          navigate(path);
                        }}
                      >
                        打开该页面
                      </Button>
                    ))}
                  </Space>
                ),
                children: <ChapterBody chapter={chapter} role={role} />,
              }))}
            />
          )}

          <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
            指南是说明书，不构成任何授权依据；实际可执行的操作以系统判定为准。
          </Paragraph>
        </Card>
      </Col>
    </Row>
  );
}

function ChapterBody({
  chapter,
  role,
}: {
  readonly chapter: GuideChapter;
  readonly role: ReturnType<typeof resolveRole>['role'];
}): JSX.Element {
  const whatBlocks = blocksOfKind(chapter, 'what').filter((b) => isVisible(b.roles, role));
  const howBlocks = blocksOfKind(chapter, 'how').filter((b) => isVisible(b.roles, role));
  const cautionBlocks = blocksOfKind(chapter, 'caution').filter((b) => isVisible(b.roles, role));
  const faqBlocks = blocksOfKind(chapter, 'faq').filter((b) => isVisible(b.roles, role));

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      {whatBlocks.map((block, index) => (
        <div key={`what-${String(index)}`}>
          <Paragraph strong>是什么</Paragraph>
          {block.items.map((item, i) => (
            <Paragraph key={String(i)} style={{ marginBottom: 4 }}>
              {item}
            </Paragraph>
          ))}
        </div>
      ))}

      {howBlocks.map((block, index) => (
        <div key={`how-${String(index)}`}>
          <Paragraph strong>怎么做</Paragraph>
          <Steps
            direction="vertical"
            size="small"
            current={-1}
            items={block.items.map((item) => ({ title: item }))}
          />
        </div>
      ))}

      {cautionBlocks.map((block, index) => (
        <div key={`caution-${String(index)}`}>
          <Paragraph strong>注意什么</Paragraph>
          <Alert
            type="warning"
            showIcon
            message={
              <Space direction="vertical" size={4}>
                {block.items.map((item, i) => (
                  <Text key={String(i)}>{item}</Text>
                ))}
              </Space>
            }
          />
        </div>
      ))}

      {faqBlocks.map((block, index) => (
        <div key={`faq-${String(index)}`}>
          <Collapse
            size="small"
            items={block.items.map((item, i) => {
              const split = item.indexOf('答：');
              const question = split > 0 ? item.slice(0, split).replace(/^问：/, '') : item;
              const answer = split > 0 ? item.slice(split + '答：'.length) : '';
              return {
                key: `faq-${String(i)}`,
                label: <Text strong>{question}</Text>,
                children: <Paragraph style={{ marginBottom: 0 }}>{answer}</Paragraph>,
              };
            })}
          />
        </div>
      ))}
    </Space>
  );
}
